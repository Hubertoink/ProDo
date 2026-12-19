; ProDo ${VERSION} Windows x64, NSIS 3.13 (Unicode)
; Extract the official Windows ZIP into payload\, copy ui\assets\prodo.ico next to
; this script, and supply Microsoft's signed Evergreen WebView2 bootstrapper.
; Compile with makensis /INPUTCHARSET UTF8 /DVERSION=X.Y.Z setup.nsi
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!ifndef VERSION
  !error "Supply /DVERSION=X.Y.Z"
!endif
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ProDo"
!define WEBVIEW "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "ProDo"
OutFile "ProDo-${VERSION}-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\ProDo"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
BrandingText "ProDo  ·  ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "ProDo"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "ProDo Setup (Windows x64)"
VIAddVersionKey "LegalCopyright" "ProDo  ·  Hubertoink"
VIAddVersionKey "CompanyName" "Hubertoink"
!define MUI_ICON "prodo.ico"
!define MUI_UNICON "prodo.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "ProDo ${VERSION} installieren"
!define MUI_WELCOMEPAGE_TEXT "ProDo wird für dein Windows-Konto installiert. Du findest die App anschließend im Startmenü.$\r$\n$\r$\nSchließe vor der Installation ProDo und den MCP-Adapter. Lokale Projekte bleiben erhalten.$\r$\n$\r$\nFalls Microsoft Edge WebView2 fehlt, wird die Laufzeit über das Internet installiert."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\ProDo.exe"
!define MUI_FINISHPAGE_RUN_TEXT "ProDo starten"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "ProDo und der MCP-Adapter werden entfernt. Deine persönlichen Projekte und Einstellungen bleiben gespeichert.$\r$\n$\r$\nSchließe vor dem Fortfahren beide Programme."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "German"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "ProDo benötigt ein 64-Bit-Windows." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
FunctionEnd

Function CheckWebView
  SetRegView 32
  ReadRegStr $0 HKLM "${WEBVIEW}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${WEBVIEW}" "pv"
  ${EndIf}
  ${If} $0 == "0.0.0.0"
    StrCpy $0 ""
  ${EndIf}
FunctionEnd

Section "ProDo"
  SetShellVarContext current
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    ; Let the updater finish exiting before opening the running executable for writing.
    Sleep 1000
  ${EndIf}
  Call CheckWebView
  ${If} $0 == ""
    DetailPrint "Microsoft Edge WebView2 wird installiert …"
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File "MicrosoftEdgeWebview2Setup.exe"
    ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $1
    Call CheckWebView
    ${If} $0 == ""
      MessageBox MB_OK|MB_ICONSTOP "WebView2 konnte nicht installiert werden. Prüfe deine Internetverbindung und starte das Setup erneut." /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${EndIf}
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "payload\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\ProDo.lnk" "$INSTDIR\ProDo.exe" "" "$INSTDIR\ProDo.exe" 0
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "ProDo"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Hubertoink"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" '"$INSTDIR\ProDo.exe",0'
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "${UNKEY}" "URLInfoAbout" "https://github.com/Hubertoink/ProDo"
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
SectionEnd

Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    ClearErrors
    ${GetOptions} $R0 "/R" $R1
    ${IfNot} ${Errors}
      SetOutPath "$INSTDIR"
      Exec '"$INSTDIR\ProDo.exe"'
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  ${If} $0 == "$INSTDIR"
    Delete "$SMPROGRAMS\ProDo.lnk"
    DeleteRegKey HKCU "${UNKEY}"
  ${EndIf}
  Delete "$INSTDIR\ProDo.exe"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\dist\prodo-mcp.exe"
  Delete "$INSTDIR\docs\Betrieb.md"
  Delete "$INSTDIR\docs\Canva.md"
  Delete "$INSTDIR\docs\Linux.md"
  Delete "$INSTDIR\docs\MCP.md"
  Delete "$INSTDIR\docs\Projektarbeit.md"
  Delete "$INSTDIR\docs\Quellen.md"
  Delete "$INSTDIR\docs\QuickJS-LICENSE.txt"
  Delete "$INSTDIR\docs\Release.md"
  Delete "$INSTDIR\ui\widgets.js.LEGAL.txt"
  Delete "$INSTDIR\ui\assets\dm-sans-LICENSE"
  Delete "$INSTDIR\ui\assets\lucide-LICENSE"
  Delete "$INSTDIR\ui\assets\warp-echo-LICENSE.txt"
  RMDir "$INSTDIR\dist"
  RMDir "$INSTDIR\docs"
  RMDir "$INSTDIR\ui\assets"
  RMDir "$INSTDIR\ui"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
