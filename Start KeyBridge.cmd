@echo off
cd /d "%~dp0"
set "PYTHON_CMD=python"
if exist ".venv\Scripts\python.exe" set "PYTHON_CMD=.venv\Scripts\python.exe"
"%PYTHON_CMD%" -c "import urllib.request,json; assert 'held' in json.load(urllib.request.urlopen('http://127.0.0.1:8080/api/status',timeout=1))" 2>nul
if not errorlevel 1 (
  start "" http://127.0.0.1:8080
  exit /b
)
"%PYTHON_CMD%" main.py --web-port 8080 --open
if errorlevel 1 pause
