"""Bridge cho csTimer Now Playing (Windows).

Bắt âm thanh của riêng app Spotify (không nghe call, game, video), gửi qua ws://127.0.0.1:8765:
  {"bass": 0..1, "bars": [32 số 0..1]}                        ~30 lần/giây
  {"type": "now", "now": {title, artist, playing} | null}     từ app Spotify
"""
import argparse
import asyncio
import json
import time

import numpy as np
from websockets.asyncio.server import broadcast, serve
from websockets.exceptions import ConnectionClosed

from process_audio import RATE, SpotifyAudio

try:
    from winrt.windows.media.control import (
        GlobalSystemMediaTransportControlsSessionManager as MediaManager,
    )
    import winrt.windows.foundation  # noqa: F401
    import winrt.windows.foundation.collections  # noqa: F401
except ImportError:
    MediaManager = None

N_BARS = 32
FFT_SIZE = 2048
FPS = 30
DB_RANGE = 45.0
PLAYING = 4  # GlobalSystemMediaTransportControlsSessionPlaybackStatus.PLAYING


class Analyzer:
    """Đổi một đoạn âm thanh mono thành 32 dải (chia theo thang log) và mức bass."""

    def __init__(self, rate):
        self.window = np.hanning(FFT_SIZE)
        freqs = np.geomspace(40, min(16000, rate / 2), N_BARS + 1)
        edges = np.round(freqs * FFT_SIZE / rate).astype(int)
        edges[0] = max(1, edges[0])
        for i in range(1, len(edges)):  # mỗi dải có ít nhất 1 bin riêng
            edges[i] = max(edges[i], edges[i - 1] + 1)
        self.edges = edges
        centers = np.sqrt(freqs[:-1] * freqs[1:])
        self.tilt = 3.0 * np.log2(centers / centers[0]) * 0.8  # bù cho treble yếu
        self.n_bass = max(1, int(np.sum(centers < 150)))
        self.ref = -30.0  # mức tham chiếu tự động (dB)

    def __call__(self, samples):
        if np.sqrt(np.mean(samples ** 2)) < 1e-4:
            return silence()
        spec = np.abs(np.fft.rfft(samples * self.window)) / (FFT_SIZE / 4)
        band = np.array([spec[a:b].max() for a, b in zip(self.edges[:-1], self.edges[1:])])
        db = 20 * np.log10(band + 1e-9) + self.tilt
        # tự chỉnh theo âm lượng: tăng ngay, giảm chậm, không khuếch đại nhiễu nền
        self.ref = max(float(db.max()), self.ref - 6.0 / FPS, -40.0)
        bars = np.clip((db - (self.ref - DB_RANGE)) / DB_RANGE, 0, 1) ** 1.6
        return {
            "bass": round(float(bars[: self.n_bass].max()), 3),
            "bars": [round(float(v), 3) for v in bars],
        }


def silence():
    return {"bass": 0.0, "bars": [0.0] * N_BARS}


def levels(audio, analyzer):
    samples, last = audio.read()
    if time.monotonic() - last > 0.15:
        return silence()
    return analyzer(samples)


class Spotify:
    """Đọc tên bài từ app Spotify qua Windows media controls (không cần API)."""

    def __init__(self):
        self.now = None
        self.seen = False  # đã từng thấy phiên Spotify chưa

    async def read(self, manager):
        for s in manager.get_sessions():
            if "spotify" not in s.source_app_user_model_id.lower():
                continue
            p = await s.try_get_media_properties_async()
            if not p.title:
                return None
            return {
                "title": p.title,
                "artist": p.artist,
                "playing": int(s.get_playback_info().playback_status) == PLAYING,
            }
        return None

    async def watch(self):
        if MediaManager is None:
            print("Thiếu gói winrt: không đọc được tên bài (thanh nhịp vẫn chạy).")
            return
        manager = None
        while True:
            try:
                manager = manager or await MediaManager.request_async()
                self.now = await self.read(manager)
                self.seen = self.seen or self.now is not None
            except Exception as e:
                print("Lỗi đọc Spotify:", e)
                self.now, manager = None, None
            await asyncio.sleep(0.4)

    async def command(self, manager, name):
        method = {"toggle": "try_toggle_play_pause_async", "next": "try_skip_next_async",
                  "prev": "try_skip_previous_async"}.get(name)
        if method is None:
            return
        for s in manager.get_sessions():  # chỉ điều khiển Spotify
            if "spotify" in s.source_app_user_model_id.lower():
                await getattr(s, method)()
                return

    async def handle(self, message):
        if MediaManager is None:
            return
        try:
            name = json.loads(message).get("cmd")
            await self.command(await MediaManager.request_async(), name)
        except Exception as e:
            print("Lỗi điều khiển Spotify:", e)

    @property
    def muted(self):
        """Spotify đang pause/đã tắt thì cho thanh nhịp xẹp, dù app khác có tiếng."""
        if self.now is not None:
            return not self.now["playing"]
        return self.seen


def check_origin(connection, request):
    # chỉ nhận extension, không cho trang web bất kỳ đọc bài bạn đang nghe
    origin = request.headers.get("Origin")
    if origin and not origin.startswith("chrome-extension://"):
        return connection.respond(403, "forbidden\n")
    return None


async def main(port):
    clients = set()

    async def handler(ws):
        clients.add(ws)
        print("Extension đã kết nối")
        try:
            async for message in ws:
                await spotify.handle(message)
        except ConnectionClosed:
            pass
        finally:
            clients.discard(ws)
            print("Extension đã ngắt")

    audio, analyzer, spotify = SpotifyAudio(FFT_SIZE), Analyzer(RATE), Spotify()
    async with serve(handler, "127.0.0.1", port, process_request=check_origin):
        print(f"Bridge chạy tại ws://127.0.0.1:{port}  (Ctrl+C để tắt)")
        watcher = asyncio.create_task(spotify.watch())
        tick = 0
        while True:
            if clients:
                frame = levels(audio, analyzer)
                broadcast(clients, json.dumps(silence() if spotify.muted else frame))
                if tick % 12 == 0:  # ~0,4 giây
                    broadcast(clients, json.dumps({"type": "now", "now": spotify.now}))
            tick += 1
            await asyncio.sleep(1 / FPS)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    try:
        asyncio.run(main(ap.parse_args().port))
    except KeyboardInterrupt:
        pass
