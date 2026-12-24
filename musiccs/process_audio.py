"""Bắt âm thanh CỦA RIÊNG Spotify bằng WASAPI process loopback (chỉ Windows), thuần ctypes."""
import ctypes as C
import threading
import time
import uuid
from ctypes import wintypes as W

import numpy as np

RATE = 48000
HRESULT = C.c_long
FUNC = getattr(C, "WINFUNCTYPE", C.CFUNCTYPE)


class GUID(C.Structure):
    _fields_ = [("b", C.c_ubyte * 16)]

    def __init__(self, text=None):
        super().__init__()
        if text:
            self.b[:] = uuid.UUID(text).bytes_le


IID_IAudioClient = GUID("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2")
IID_IAudioCaptureClient = GUID("C8ADBD64-E71E-48A0-A4DE-185C395CD317")
HANDLER_IIDS = {
    uuid.UUID(t).bytes_le
    for t in (
        "00000000-0000-0000-C000-000000000046",  # IUnknown
        "94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90",  # IAgileObject (bắt buộc)
        "41D949AB-9862-444A-80F6-C261334DA5EB",  # completion handler
    )
}


class ActivationParams(C.Structure):
    _fields_ = [("type", C.c_int), ("pid", W.DWORD), ("mode", C.c_int)]


class PropVariantBlob(C.Structure):
    _fields_ = [("vt", W.WORD), ("r1", W.WORD), ("r2", W.WORD), ("r3", W.WORD),
                ("size", W.ULONG), ("data", C.c_void_p)]


class WaveFormat(C.Structure):
    _pack_ = 1
    _fields_ = [("tag", W.WORD), ("channels", W.WORD), ("rate", W.DWORD),
                ("bytes_per_sec", W.DWORD), ("align", W.WORD), ("bits", W.WORD),
                ("extra", W.WORD)]


class ProcessEntry(C.Structure):
    _fields_ = [("size", W.DWORD), ("usage", W.DWORD), ("pid", W.DWORD),
                ("heap", C.c_void_p), ("module", W.DWORD), ("threads", W.DWORD),
                ("parent", W.DWORD), ("priority", W.LONG), ("flags", W.DWORD),
                ("exe", W.WCHAR * 260)]


def com(obj, index, *argtypes):
    """Gọi hàm thứ index trong vtable của đối tượng COM, lỗi thì ném OSError."""
    vtable = C.cast(obj, C.POINTER(C.POINTER(C.c_void_p)))[0]
    method = FUNC(HRESULT, C.c_void_p, *argtypes)(vtable[index])

    def call(*args):
        hr = method(obj, *args)
        if hr < 0:
            raise OSError(f"WASAPI lỗi 0x{hr & 0xFFFFFFFF:08X}")
        return hr

    return call


def release(obj):
    if obj:
        vtable = C.cast(obj, C.POINTER(C.POINTER(C.c_void_p)))[0]
        FUNC(W.ULONG, C.c_void_p)(vtable[2])(obj)


class CompletionHandler:
    """Đối tượng COM tối thiểu để Windows báo khi kích hoạt xong."""

    def __init__(self):
        self.done = threading.Event()

        def query(this, iid, out):
            if C.string_at(iid, 16) in HANDLER_IIDS:
                out[0] = this
                return 0
            out[0] = None
            return -2147467262  # E_NOINTERFACE

        def completed(_this, _operation):
            self.done.set()
            return 0

        ptr = C.c_void_p
        self.funcs = (
            FUNC(HRESULT, ptr, ptr, C.POINTER(ptr))(query),
            FUNC(W.ULONG, ptr)(lambda _this: 1),
            FUNC(W.ULONG, ptr)(lambda _this: 1),
            FUNC(HRESULT, ptr, ptr)(completed),
        )
        self.vtable = (ptr * 4)(*[C.cast(f, ptr) for f in self.funcs])
        self.instance = ptr(C.addressof(self.vtable))
        self.pointer = C.addressof(self.instance)


_alive = []  # giữ handler sống nếu Windows gọi lại muộn


def activate(pid):
    """Trả về IAudioClient chỉ nghe tiến trình pid và các tiến trình con."""
    params = ActivationParams(1, pid, 0)  # PROCESS_LOOPBACK, INCLUDE_TARGET_PROCESS_TREE
    prop = PropVariantBlob(vt=65, size=C.sizeof(params), data=C.addressof(params))
    handler = CompletionHandler()
    _alive[:] = _alive[-3:] + [handler]
    fn = C.windll.mmdevapi.ActivateAudioInterfaceAsync
    fn.restype = HRESULT
    fn.argtypes = [W.LPCWSTR, C.POINTER(GUID), C.POINTER(PropVariantBlob),
                   C.c_void_p, C.POINTER(C.c_void_p)]
    operation = C.c_void_p()
    hr = fn("VAD\\Process_Loopback", C.byref(IID_IAudioClient), C.byref(prop),
            handler.pointer, C.byref(operation))
    if hr < 0:
        raise OSError(f"Không kích hoạt được (0x{hr & 0xFFFFFFFF:08X})")
    try:
        if not handler.done.wait(3):
            raise OSError("Windows không phản hồi khi kích hoạt")
        result, client = HRESULT(), C.c_void_p()
        com(operation, 3, C.POINTER(HRESULT), C.POINTER(C.c_void_p))(
            C.byref(result), C.byref(client))
        if result.value < 0:
            raise OSError(f"Không bắt được tiến trình (0x{result.value & 0xFFFFFFFF:08X})")
        return client
    finally:
        release(operation)


def spotify_pid():
    """PID của tiến trình Spotify.exe gốc (cha của các tiến trình Spotify còn lại)."""
    k = C.windll.kernel32
    k.CreateToolhelp32Snapshot.restype = W.HANDLE
    k.CreateToolhelp32Snapshot.argtypes = [W.DWORD, W.DWORD]
    k.Process32FirstW.argtypes = k.Process32NextW.argtypes = [W.HANDLE, C.POINTER(ProcessEntry)]
    k.CloseHandle.argtypes = [W.HANDLE]
    snap = k.CreateToolhelp32Snapshot(2, 0)
    entry = ProcessEntry(size=C.sizeof(ProcessEntry))
    found = {}
    ok = k.Process32FirstW(snap, C.byref(entry))
    while ok:
        if entry.exe.lower() == "spotify.exe":
            found[entry.pid] = entry.parent
        ok = k.Process32NextW(snap, C.byref(entry))
    k.CloseHandle(snap)
    return next((pid for pid, parent in found.items() if parent not in found), None)


class SpotifyAudio:
    """Luồng nền giữ FFT_SIZE mẫu mono mới nhất của Spotify."""

    def __init__(self, size):
        self.lock = threading.Lock()
        self.buf = np.zeros(size, dtype=np.float32)
        self.last_data = 0.0
        threading.Thread(target=self._run, daemon=True).start()

    def read(self):
        with self.lock:
            return self.buf.copy(), self.last_data

    def _run(self):
        C.windll.ole32.CoInitializeEx(None, 0)
        last_error = None
        while True:
            try:
                pid = spotify_pid()
                if pid:
                    self._capture(pid)
                    last_error = None
            except OSError as e:
                if str(e) != last_error:
                    last_error = str(e)
                    print("Chưa bắt được âm thanh Spotify:", e)
            time.sleep(2)

    def _capture(self, pid):
        k = C.windll.kernel32
        k.CreateEventW.restype = W.HANDLE
        k.CreateEventW.argtypes = [C.c_void_p, W.BOOL, W.BOOL, W.LPCWSTR]
        k.WaitForSingleObject.argtypes = [W.HANDLE, W.DWORD]
        k.CloseHandle.argtypes = [W.HANDLE]
        client, capture, event = activate(pid), C.c_void_p(), None
        try:
            fmt = WaveFormat(1, 2, RATE, RATE * 4, 4, 16, 0)  # PCM 16-bit stereo
            flags = 0x00020000 | 0x00040000 | 0x80000000  # loopback, event, tự đổi định dạng
            com(client, 3, C.c_int, W.DWORD, C.c_longlong, C.c_longlong,
                C.POINTER(WaveFormat), C.c_void_p)(0, flags, 200000, 0, C.byref(fmt), None)
            event = k.CreateEventW(None, False, False, None)
            com(client, 13, W.HANDLE)(event)
            com(client, 14, C.POINTER(GUID), C.POINTER(C.c_void_p))(
                C.byref(IID_IAudioCaptureClient), C.byref(capture))
            next_size = com(capture, 5, C.POINTER(C.c_uint32))
            get = com(capture, 3, C.POINTER(C.c_void_p), C.POINTER(C.c_uint32),
                      C.POINTER(W.DWORD), C.c_void_p, C.c_void_p)
            done = com(capture, 4, C.c_uint32)
            com(client, 10)()  # Start
            print("Đang nghe riêng Spotify (PID", pid, ")")
            checked = time.monotonic()
            while True:
                k.WaitForSingleObject(event, 100)
                size = C.c_uint32()
                next_size(C.byref(size))
                while size.value:
                    data, frames, status = C.c_void_p(), C.c_uint32(), W.DWORD()
                    get(C.byref(data), C.byref(frames), C.byref(status), None, None)
                    if status.value & 2:  # gói im lặng
                        x = np.zeros(frames.value, dtype=np.float32)
                    else:
                        raw = np.frombuffer(C.string_at(data, frames.value * 4), dtype=np.int16)
                        x = raw.reshape(-1, 2).mean(axis=1).astype(np.float32) / 32768
                    done(frames.value)
                    x = x[-len(self.buf):]
                    with self.lock:
                        self.buf = np.concatenate((self.buf[len(x):], x))
                        self.last_data = time.monotonic()
                    next_size(C.byref(size))
                if time.monotonic() - checked > 2:
                    checked = time.monotonic()
                    if spotify_pid() != pid:  # Spotify đã tắt hoặc mở lại
                        return
        finally:
            release(capture)
            release(client)
            if event:
                k.CloseHandle(event)
