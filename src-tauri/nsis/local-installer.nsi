; Local Linux -> Windows x64 packaging for the same Tauri application and Node sidecar.
; makensis -DSTAGE=/absolute/stage -DOUTPUT=/absolute/setup.exe -DAPPVERSION=1.0.8 local-installer.nsi
Unicode true
ManifestDPIAware true
!ifdef FASTBUILD
SetCompressor /SOLID zlib
!else
SetCompressor /SOLID lzma
SetCompressorDictSize 48
!endif
!include WordFunc.nsh
RequestExecutionLevel user
!include MUI2.nsh
!include x64.nsh

Name "Yaply"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\YunhuLaoda"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\YunhuLaoda"
!define MUI_ICON "..\icons\icon.ico"
!define MUI_UNICON "..\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\yunhulaoda-desktop.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
VIProductVersion "${APPVERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "Yaply"
VIAddVersionKey /LANG=2052 "FileDescription" "Yaply Windows x64 安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${APPVERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${APPVERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "YunhuLaoda contributors"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "此安装包需要 64 位 Windows 10 或更新版本。"
    Abort
  ${EndIf}
  SetRegView 64
  ReadRegStr $0 HKCU "${UNINSTKEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $1 $0 1
    ${If} $1 == '$\"'
      StrCpy $0 $0 -1 1
    ${EndIf}
    StrCpy $INSTDIR $0
  ${EndIf}
FunctionEnd

Section "Yaply" Main
  SetShellVarContext current
  ; Existing files may be locked by the running app. Do not silently skip them.
  SetOverwrite on
!ifdef ONLINE
  ; Verify the existing runtime before reuse. Download to a temporary directory before replacing anything.
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  System::Call 'kernel32::SetEnvironmentVariableW(w "YH_INSTALL_ROOT", w "$INSTDIR") i.r0'
  DetailPrint "正在校验 Node.js 运行时，首次安装需从 nodejs.org 下载约 34 MB…"
  nsExec::ExecToLog /TIMEOUT=240000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$ErrorActionPreference=$\'Stop$\'; $$h=$\'dccc52de28d8df2ee22d2062424f8c563070d95d8ad70c54c4bf01d590dec14f$\'; $$old=Join-Path $$env:YH_INSTALL_ROOT node.exe; if ((Test-Path -LiteralPath $$old) -and ((Get-FileHash -LiteralPath $$old).Hash -eq $$h)){exit 10}; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; (New-Object Net.WebClient).DownloadFile($\'https://nodejs.org/dist/v22.23.4/node-v22.23.4-win-x64.zip$\',$\'runtime.zip$\'); if ((Get-FileHash runtime.zip).Hash -ne $\'cbc74b5e0982c9dbb41525fd8fb5dcd32fbee237863f7829072f4639a1ce5f20$\'){exit 1}"'
  Pop $0
  StrCmp $0 10 runtimeReady
  StrCmp $0 0 0 runtimeFailed
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$ErrorActionPreference=$\'Stop$\'; Add-Type -AssemblyName System.IO.Compression.FileSystem; $$zip=[IO.Compression.ZipFile]::OpenRead($\'runtime.zip$\'); [IO.Compression.ZipFileExtensions]::ExtractToFile($$zip.GetEntry($\'node-v22.23.4-win-x64/node.exe$\'),$\'node.exe$\'); $$zip.Dispose(); if ((Get-FileHash node.exe).Hash -ne $\'dccc52de28d8df2ee22d2062424f8c563070d95d8ad70c54c4bf01d590dec14f$\'){exit 1}"'
  Pop $0
  StrCmp $0 0 0 runtimeFailed
  CreateDirectory "$INSTDIR"
  ClearErrors
  CopyFiles /SILENT "$PLUGINSDIR\node.exe" "$INSTDIR"
  IfErrors runtimeFailed runtimeReady
  runtimeFailed:
    MessageBox MB_ICONSTOP "运行时下载、校验或复制失败。请关闭云湖后重试，或使用完整版安装包。"
    Abort
  runtimeReady:
!endif
  SetOutPath "$INSTDIR"
  File "${STAGE}/yunhulaoda-desktop.exe"
  File "${STAGE}/WebView2Loader.dll"
!ifndef ONLINE
  File "${STAGE}/node.exe"
!endif
  File "${STAGE}/server-bundle.mjs"
  File "${STAGE}/MicrosoftEdgeWebview2Setup.exe"
  ; Vite writes content-hashed files. Replace the old set on upgrade.
  RMDir /r "$INSTDIR\dist\assets"
  SetOutPath "$INSTDIR\dist"
  File /r "${STAGE}/dist/*"
  SetOutPath "$INSTDIR"
  ; Install the Microsoft Evergreen WebView2 runtime if the machine has none.
  ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ReadRegStr $1 HKLM "Software\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${VersionCompare} "$0" "159.0.4402.72" $3
  ${VersionCompare} "$1" "159.0.4402.72" $4
  ${If} $3 == 2
  ${AndIf} $4 == 2
    DetailPrint "正在安装 Microsoft WebView2 运行时…"
    ExecWait '$\"$INSTDIR\MicrosoftEdgeWebview2Setup.exe$\" /silent /install' $2
    ${If} $2 != 0
      MessageBox MB_ICONEXCLAMATION "请通过 Windows 更新或微软官方安装程序更新 WebView2。"
    ${EndIf}
  ${EndIf}
  Delete "$INSTDIR\MicrosoftEdgeWebview2Setup.exe"
  ; Windows decompresses this in place and retains the original signed Node binary.
  nsExec::ExecToLog '"$SYSDIR\compact.exe" /C /I /Q /F /EXE:LZX "$INSTDIR\node.exe" "$INSTDIR\yunhulaoda-desktop.exe" "$INSTDIR\server-bundle.mjs"'
  Pop $0
  nsExec::ExecToLog '"$SYSDIR\compact.exe" /C /I /Q /EXE:LZX /S:"$INSTDIR\dist" *'
  Pop $0
  CreateShortcut "$DESKTOP\Yaply.lnk" "$INSTDIR\yunhulaoda-desktop.exe"
  CreateShortcut "$SMPROGRAMS\Yaply.lnk" "$INSTDIR\yunhulaoda-desktop.exe"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "YunhuLaoda"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${APPVERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\yunhulaoda-desktop.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "MainBinaryName" "yunhulaoda-desktop.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '$\"$INSTDIR\uninstall.exe$\"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  Delete "$DESKTOP\Yaply.lnk"
  Delete "$SMPROGRAMS\Yaply.lnk"
  Delete "$INSTDIR\yunhulaoda-desktop.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\server-bundle.mjs"
  RMDir /r "$INSTDIR\dist"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
SectionEnd
