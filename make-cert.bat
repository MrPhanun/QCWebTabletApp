@echo off
cd /d "%~dp0"
rem Self-signed certificate for the https address (certs\qc.crt + certs\qc.key, not in git). Uses the openssl that comes with Git.
set "OPENSSL="
for %%P in ("%ProgramFiles%\Git\mingw64\bin\openssl.exe" "%ProgramFiles%\Git\usr\bin\openssl.exe" "%LocalAppData%\Programs\Git\mingw64\bin\openssl.exe" "%LocalAppData%\Programs\Git\usr\bin\openssl.exe") do if not defined OPENSSL if exist %%P set "OPENSSL=%%~P"
if not defined OPENSSL (
  echo openssl was not found in the Git folder. https stays off, http still works.
  exit /b 1
)
if exist certs\qc.key (
  echo certs\qc.key already exists. Delete it first to make a new certificate.
  exit /b 0
)
if not exist certs mkdir certs
"%OPENSSL%" req -x509 -newkey rsa:2048 -nodes -sha256 -days 820 -keyout certs\qc.key -out certs\qc.crt -subj "/O=MCA Cambodia/CN=QC Dept App" -addext "subjectAltName=IP:192.168.1.22,IP:127.0.0.1,DNS:localhost" -addext "extendedKeyUsage=serverAuth" -addext "basicConstraints=critical,CA:FALSE"
