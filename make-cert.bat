@echo off
cd /d "%~dp0"
rem Certificates for the https address (all in certs\, not in git). Uses the openssl that comes with Git.
rem  - certs\qc-ca.crt + qc-ca.key: the company certificate (20 years). Installed once on each PC/tablet as trusted,
rem    then the browser never warns. Devices get it from http://192.168.1.22:6001/cert.html. Keep qc-ca.key safe.
rem  - certs\qc.crt + qc.key: the server's certificate, signed by the company one. To renew it, delete certs\qc.key
rem    and run this again; the devices keep trusting it, nothing to install again.
set "OPENSSL="
for %%P in ("%ProgramFiles%\Git\mingw64\bin\openssl.exe" "%ProgramFiles%\Git\usr\bin\openssl.exe" "%LocalAppData%\Programs\Git\mingw64\bin\openssl.exe" "%LocalAppData%\Programs\Git\usr\bin\openssl.exe") do if not defined OPENSSL if exist %%P set "OPENSSL=%%~P"
if not defined OPENSSL (
  echo openssl was not found in the Git folder. https stays off, http still works.
  exit /b 1
)
if not exist certs mkdir certs

if not exist certs\qc-ca.key (
  echo === Making the company certificate ===
  "%OPENSSL%" req -x509 -newkey rsa:2048 -nodes -sha256 -days 7300 -keyout certs\qc-ca.key -out certs\qc-ca.crt -subj "/O=MCA Cambodia/CN=MCA Cambodia QC Root" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" -addext "subjectKeyIdentifier=hash"
  if errorlevel 1 exit /b 1
  if exist certs\qc.key del certs\qc.key
)

if exist certs\qc.key (
  echo certs\qc.key already exists. Delete it first to make a new server certificate.
  exit /b 0
)
echo === Making the server certificate ===
> certs\qc.ext echo subjectAltName=IP:192.168.1.22,IP:127.0.0.1,DNS:localhost
>> certs\qc.ext echo extendedKeyUsage=serverAuth
>> certs\qc.ext echo keyUsage=critical,digitalSignature,keyEncipherment
>> certs\qc.ext echo basicConstraints=critical,CA:FALSE
>> certs\qc.ext echo authorityKeyIdentifier=keyid
"%OPENSSL%" req -newkey rsa:2048 -nodes -sha256 -keyout certs\qc.key -out certs\qc.csr -subj "/O=MCA Cambodia/CN=QC Dept App"
if errorlevel 1 exit /b 1
"%OPENSSL%" x509 -req -in certs\qc.csr -CA certs\qc-ca.crt -CAkey certs\qc-ca.key -CAcreateserial -days 820 -sha256 -extfile certs\qc.ext -out certs\qc.crt
if errorlevel 1 (
  del certs\qc.key
  exit /b 1
)
del certs\qc.csr certs\qc.ext
