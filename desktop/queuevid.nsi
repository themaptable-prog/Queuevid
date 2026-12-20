Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
Name "Queuevid"
RequestExecutionLevel user
SetCompressor lzma
SetCompressorDictSize 16
SetDatablockOptimize off
ManifestDPIAware true
BrandingText "Queuevid 1.5.0"
!define MUI_ICON "${ICONFILE}"
!define MUI_UNICON "${ICONFILE}"
!define UNINSTALLKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Queuevid"
VIProductVersion "1.5.0.0"
VIAddVersionKey /LANG=1033 "ProductName" "Queuevid"
VIAddVersionKey /LANG=1033 "FileVersion" "1.5.0"
VIAddVersionKey /LANG=1033 "ProductVersion" "1.5.0"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Queuevid contributors"
!ifdef PORTABLE
  VIAddVersionKey /LANG=1033 "FileDescription" "Queuevid Portable"
  Caption "Queuevid Portable"
  AutoCloseWindow true
  ShowInstDetails nevershow
!else
  VIAddVersionKey /LANG=1033 "FileDescription" "Queuevid Setup"
  InstallDir "$LOCALAPPDATA\Programs\Queuevid"
  !define MUI_WELCOMEPAGE_TEXT "Install Queuevid for this Windows account. Setup includes the offline player and playback codecs.$\r$\n$\r$\nClose any running copy of Queuevid before continuing."
  !insertmacro MUI_PAGE_WELCOME
!endif
OutFile "${DEST}"
!insertmacro MUI_PAGE_INSTFILES
!ifndef PORTABLE
  !define MUI_FINISHPAGE_RUN "$INSTDIR\Queuevid.exe"
  !insertmacro MUI_PAGE_FINISH
  !insertmacro MUI_UNPAGE_CONFIRM
  !insertmacro MUI_UNPAGE_INSTFILES
!endif
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Queuevid requires 64-bit Windows."
    Abort
  ${EndIf}
!ifndef PORTABLE
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Queuevid"
!endif
FunctionEnd

Section "Queuevid"
!ifdef PORTABLE
  InitPluginsDir
  StrCpy $INSTDIR "$PLUGINSDIR\Queuevid"
!endif
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD}\*.*"
!ifdef PORTABLE
  HideWindow
  ClearErrors
  ExecWait '"$INSTDIR\Queuevid.exe"'
  IfErrors 0 +2
    MessageBox MB_ICONSTOP "Windows could not start Queuevid. Check free space and folder access."
  SetOutPath "$TEMP"
!else
  SetShellVarContext current
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Queuevid.lnk" "$INSTDIR\Queuevid.exe"
  CreateShortCut "$DESKTOP\Queuevid.lnk" "$INSTDIR\Queuevid.exe"
  WriteRegStr HKCU "${UNINSTALLKEY}" "DisplayName" "Queuevid"
  WriteRegStr HKCU "${UNINSTALLKEY}" "DisplayVersion" "1.5.0"
  WriteRegStr HKCU "${UNINSTALLKEY}" "Publisher" "Queuevid"
  WriteRegStr HKCU "${UNINSTALLKEY}" "DisplayIcon" "$INSTDIR\Queuevid.exe"
  WriteRegStr HKCU "${UNINSTALLKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALLKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALLKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALLKEY}" "NoRepair" 1
!endif
SectionEnd

!ifndef PORTABLE
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Queuevid.lnk"
  Delete "$DESKTOP\Queuevid.lnk"
  !include "${REMOVEFILES}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALLKEY}"
SectionEnd
!endif
