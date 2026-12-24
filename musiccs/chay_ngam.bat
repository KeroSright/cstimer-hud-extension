@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (
  echo Hay chay start_bridge.bat mot lan truoc de cai thu vien.
  pause
  exit /b 1
)
set "BRIDGE_DIR=%~dp0"
powershell -NoProfile -Command "$d=$env:BRIDGE_DIR; $s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\csTimerBridge.lnk'); $s.TargetPath=$d+'.venv\Scripts\pythonw.exe'; $s.Arguments='beat_bridge.py'; $s.WorkingDirectory=$d; $s.Save()"
if errorlevel 1 (
  echo Khong tao duoc shortcut khoi dong.
  pause
  exit /b 1
)
start "" ".venv\Scripts\pythonw.exe" beat_bridge.py
echo Xong. Bridge dang chay ngam va se tu bat khi mo may.
pause
