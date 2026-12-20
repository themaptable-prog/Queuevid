Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
Name "Queuevid"
RequestExecutionLevel user
!ifdef SMALL_DOWNLOAD
  SetCompressor lzma
  SetCompressorDictSize 16
!else
  SetCompressor zlib
!endif
SetDatablockOptimize off
ManifestDPIAware true
BrandingText "Queuevid ${APPVER}"
!define MUI_ICON "${ICONFILE}"
!define MUI_UNICON "${ICONFILE}"
!define UNINSTALLKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Queuevid"
VIProductVersion "${APPVER}"
VIAddVersionKey /LANG=1033 "ProductName" "Queuevid"
VIAddVersionKey /LANG=1033 "FileVersion" "${APPVER}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${APPVER}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Queuevid contributors"
!ifdef PORTABLE
  VIAddVersionKey /LANG=1033 "FileDescription" "Queuevid Portable"
  Caption "Queuevid Portable"
  AutoCloseWindow true
  ShowInstDetails nevershow
!else
  VIAddVersionKey /LANG=1033 "FileDescription" "Queuevid Setup"
  InstallDir "$LOCALAPPDATA\Programs\Queuevid"
  !define MUI_WELCOMEPAGE_TEXT "Install Queuevid for this Windows account. Setup includes the offline player.$\r$\n$\r$\nClose any running copy of Queuevid before continuing."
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
  System::Call 'kernel32::GetCurrentProcessId() i.r0'
  ExecWait '"$INSTDIR\Queuevid.exe" "--queuevid-portable=$EXEPATH" "--queuevid-launcher-pid=$0"'
  IfErrors 0 +2
    MessageBox MB_ICONSTOP "Windows could not start Queuevid. Check free space and folder access."
  SetOutPath "$TEMP"
!else
  SetShellVarContext current
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Queuevid.lnk" "$INSTDIR\Queuevid.exe"
  CreateShortCut "$DESKTOP\Queuevid.lnk" "$INSTDIR\Queuevid.exe"
  WriteRegStr HKCU "${UNINSTALLKEY}" "DisplayName" "Queuevid"
  WriteRegStr HKCU "${UNINSTALLKEY}" "DisplayVersion" "${APPVER}"
  WriteRegStr HKCU "${UNINSTALLKEY}" "Publisher" "Queuevid"
  WriteRegStr HKCU "${UNINSTALLKEY}" "DisplayIcon" "$INSTDIR\Queuevid.exe"
  WriteRegStr HKCU "${UNINSTALLKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALLKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALLKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALLKEY}" "NoRepair" 1
  ; Only an explicit, successful update relaunches the player silently.
  IfErrors install_error
  IfSilent 0 install_done
  ${GetParameters} $0
  ${GetOptions} $0 "/QUEUEVIDUPDATE" $1
  IfErrors install_done
  StrCmp $1 "" 0 install_done
  Exec '"$INSTDIR\Queuevid.exe"'
  IfErrors install_error install_done
  install_error:
    SetErrorLevel 2
    Abort
  install_done:
    ClearErrors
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
