@echo off
setlocal
set "PORTABLE_PYTHON=%~dp0runtime\python\python.exe"
if exist "%PORTABLE_PYTHON%" (
  "%PORTABLE_PYTHON%" -E -s "%~dp0app\organizer_launcher.py" %*
  if errorlevel 1 pause
  exit /b
)
set "ORGANIZER_PYTHON=%LOCALAPPDATA%\hermes\hermes-agent\venv\Scripts\python.exe"
if exist "%ORGANIZER_PYTHON%" (
  "%ORGANIZER_PYTHON%" "%~dp0app\organizer_launcher.py" %*
) else (
  python "%~dp0app\organizer_launcher.py" %*
)
if errorlevel 1 pause
