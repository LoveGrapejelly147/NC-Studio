; SPDX-License-Identifier: GPL-3.0-or-later
; Directory-based Windows installer. No registry, shell integration or network.
Unicode true
RequestExecutionLevel user
SetCompressor zlib
CRCCheck force
AllowSkipFiles off
SetOverwrite off
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"
!include "work\payload.nsh"

Name "数控实训室 NC Studio 0.3.0"
OutFile "${SETUP_EXE}"
InstallDir "$LOCALAPPDATA\NC-Studio-0.3.0"
BrandingText "NC Studio 0.3.0  |  GPL-3.0-or-later"
VIProductVersion 0.3.0.0
VIAddVersionKey /LANG=2052 "ProductName" "数控实训室"
VIAddVersionKey /LANG=2052 "ProductVersion" "0.3.0"
VIAddVersionKey /LANG=2052 "FileVersion" "0.3.0.0"
VIAddVersionKey /LANG=2052 "FileDescription" "数控实训室 NC Studio 离线安装程序"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Based on CNC Simulator by Ismael Figueiredo, GPL-3.0-or-later"

!define MUI_ABORTWARNING
!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_LANGDLL_WINDOWTITLE "数控实训室 NC Studio"
!define MUI_LANGDLL_INFO "请选择语言 / Select language / Idioma"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${GPL}"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDestination
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "$(Done)"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "$(Removed)"
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "Spanish"

LangString Done ${LANG_SIMPCHINESE} "数控实训室已安装。$\r$\n$\r$\n请打开以下目录，双击 ${APP_EXE} 启动程序。卸载时请运行 ${UNINSTALLER}。$\r$\n$\r$\n$INSTDIR"
LangString Done ${LANG_ENGLISH} "NC Studio is installed. Open this folder and run ${APP_EXE} to start or ${UNINSTALLER} to uninstall.$\r$\n$\r$\n$INSTDIR"
LangString Done ${LANG_PORTUGUESEBR} "NC Studio instalado. Abra esta pasta e execute ${APP_EXE} para iniciar ou ${UNINSTALLER} para desinstalar.$\r$\n$\r$\n$INSTDIR"
LangString Done ${LANG_SPANISH} "NC Studio se ha instalado. Abra esta carpeta y ejecute ${APP_EXE} para iniciar o ${UNINSTALLER} para desinstalar.$\r$\n$\r$\n$INSTDIR"
LangString Removed ${LANG_SIMPCHINESE} "数控实训室已卸载。新增或修改过的文件和个人设置均已保留。"
LangString Removed ${LANG_ENGLISH} "NC Studio was uninstalled. Added or changed files and user preferences were kept."
LangString Removed ${LANG_PORTUGUESEBR} "NC Studio foi desinstalado. Os arquivos novos ou alterados e as preferências foram mantidos."
LangString Removed ${LANG_SPANISH} "NC Studio se ha desinstalado. Se conservaron los archivos nuevos o modificados y las preferencias."
LangString NewFolder ${LANG_SIMPCHINESE} "请选择本地磁盘上尚不存在的新目录。父目录必须已存在且不能包含联接点或符号链接。请缩短过长的路径。"
LangString NewFolder ${LANG_ENGLISH} "Choose a new folder on a local drive. The parent must exist and contain no junctions or links. Shorten long paths."
LangString NewFolder ${LANG_PORTUGUESEBR} "Escolha uma pasta nova em uma unidade local. A pasta pai deve existir, sem junções ou links. Encurte caminhos longos."
LangString NewFolder ${LANG_SPANISH} "Elija una carpeta nueva en una unidad local. La carpeta superior debe existir y no contener enlaces ni uniones. Acorte las rutas largas."
LangString InstallError ${LANG_SIMPCHINESE} "安装未完成。请检查磁盘空间和写入权限，选择新目录后重试。"
LangString InstallError ${LANG_ENGLISH} "Installation incomplete. Check disk space and write permissions, then retry in a new directory."
LangString InstallError ${LANG_PORTUGUESEBR} "Instalação incompleta. Verifique o espaço e a permissão de gravação. Tente novamente em uma pasta nova."
LangString InstallError ${LANG_SPANISH} "Instalación incompleta. Compruebe el espacio y el permiso de escritura. Vuelva a intentarlo en otra carpeta."
LangString RemoveError ${LANG_SIMPCHINESE} "无法安全卸载。请关闭程序，检查安装目录、文件清单和写入权限后重试。"
LangString RemoveError ${LANG_ENGLISH} "Cannot safely uninstall. Close the application and check the folder, manifest and write permissions."
LangString RemoveError ${LANG_PORTUGUESEBR} "Não foi possível desinstalar com segurança. Feche o aplicativo e verifique a pasta, o manifesto e as permissões."
LangString RemoveError ${LANG_SPANISH} "No se puede desinstalar de forma segura. Cierre la aplicación y compruebe la carpeta, el manifiesto y los permisos."

Function .onInit
  StrCpy $LANGUAGE ${LANG_SIMPCHINESE}
  !insertmacro MUI_LANGDLL_DISPLAY
  ${Unless} ${RunningX64}
    MessageBox MB_ICONSTOP|MB_OK "NC Studio 0.3.0 · Windows x64" /SD IDOK
    SetErrorLevel 11
    Abort
  ${EndUnless}
FunctionEnd

Function un.onInit
  StrCpy $LANGUAGE ${LANG_SIMPCHINESE}
  !insertmacro MUI_UNGETLANGUAGE
FunctionEnd

; Require a canonical local path with an existing, non-redirected parent.
; The final component must be fresh on install, and a real folder on uninstall.
!macro DefineRootCheck Prefix
Function ${Prefix}CheckRoot
  StrCpy $R9 0
  StrLen $0 $INSTDIR
  IntCmp $0 4 0 Invalid 0
  IntCmp $0 ${MAX_ROOT} 0 0 Invalid
  StrCpy $0 $INSTDIR 2 1
  StrCmp $0 ":\" 0 Invalid
  StrCpy $0 $INSTDIR 3
  System::Call 'kernel32::GetDriveTypeW(w r0)i.r1'
  StrCmp $1 2 Local
  StrCmp $1 3 0 Invalid
Local:
  StrCpy $0 "$INSTDIR"
  System::Call 'kernel32::GetFullPathNameW(w r0,i 260,w .r1,p 0)i.r2'
  StrCmp $2 0 Invalid
  StrCmp $1 $INSTDIR 0 Invalid
!if "${Prefix}" == ""
  System::Call 'kernel32::GetFileAttributesW(w r0)i.r1'
  StrCmp $1 -1 0 Invalid
  ${GetParent} "$0" $0
!endif
Ancestors:
  StrLen $1 $0
  IntCmp $1 3 Valid Valid 0
  System::Call 'kernel32::GetFileAttributesW(w r0)i.r1'
  ; FILE_ATTRIBUTE_DIRECTORY set, FILE_ATTRIBUTE_REPARSE_POINT clear.
  IntOp $1 $1 & 0x410
  StrCmp $1 16 0 Invalid
  ${GetParent} "$0" $0
  Goto Ancestors
Valid:
  StrCpy $R9 1
Invalid:
FunctionEnd
!macroend
!insertmacro DefineRootCheck ""
!insertmacro DefineRootCheck "un."

Function CheckDestination
  Call CheckRoot
  StrCmp $R9 1 Valid
  MessageBox MB_ICONEXCLAMATION|MB_OK "$(NewFolder)" /SD IDOK
  Abort
Valid:
FunctionEnd

Section "NC Studio"
  ; The directory page is skipped during /S installs. Check again and
  ; atomically claim a fresh leaf before extracting anything.
  Call CheckRoot
  StrCmp $R9 1 0 Invalid
  StrCpy $0 $INSTDIR
  System::Call 'kernel32::CreateDirectoryW(w r0,p 0)i.r1'
  StrCmp $1 1 0 Invalid
  ClearErrors
  !insertmacro DeployFiles
  WriteUninstaller "$INSTDIR\${UNINSTALLER}"
  IfErrors InstallFailed
  SetErrorLevel 0
  Goto DoneInstalling
Invalid:
  MessageBox MB_ICONSTOP|MB_OK "$(NewFolder)" /SD IDOK
  SetErrorLevel 10
  Abort
InstallFailed:
  MessageBox MB_ICONSTOP|MB_OK "$(InstallError)" /SD IDOK
  SetErrorLevel 12
  Abort
DoneInstalling:
SectionEnd

; SHA-256 of the regular file in $R0 -> $R2. On failure return an empty
; string. CRYPT_VERIFYCONTEXT avoids creating a persistent key container.
Function un.Hash
  StrCpy $R2 ""
  System::Call 'kernel32::GetFileAttributesW(w R0)i.r0'
  IntOp $0 $0 & 0x410
  StrCmp $0 0 0 DoneHash
  ClearErrors
  FileOpen $4 "$R0" r
  IfErrors DoneHash
  System::Call 'advapi32::CryptAcquireContextW(*p .r1,p 0,p 0,i 24,i 0xF0000000)i.r6'
  StrCmp $6 0 CloseFile
  System::Call 'advapi32::CryptCreateHash(p r1,i 0x800c,p 0,i 0,*p .r2)i.r6'
  StrCmp $6 0 ReleaseProvider
  System::Alloc 65536
  Pop $3
  StrCmp $3 0 DestroyHash
ReadBlock:
  System::Call 'kernel32::ReadFile(p r4,p r3,i 65536,*i .r5,p 0)i.r6'
  StrCmp $6 0 FreeBuffer
  StrCmp $5 0 FinishHash
  System::Call 'advapi32::CryptHashData(p r2,p r3,i r5,i 0)i.r6'
  StrCmp $6 0 FreeBuffer ReadBlock
FinishHash:
  System::Call 'advapi32::CryptGetHashParam(p r2,i 2,p r3,*i 32,i 0)i.r6'
  StrCmp $6 0 FreeBuffer
  ; CRYPT_STRING_HEXRAW | CRYPT_STRING_NOCRLF
  System::Call 'crypt32::CryptBinaryToStringW(p r3,i 32,i 0x4000000c,w .r7,*i 65)i.r6'
  StrCmp $6 0 FreeBuffer
  StrCpy $R2 $7
FreeBuffer:
  System::Free $3
DestroyHash:
  System::Call 'advapi32::CryptDestroyHash(p r2)'
ReleaseProvider:
  System::Call 'advapi32::CryptReleaseContext(p r1,i 0)'
CloseFile:
  FileClose $4
DoneHash:
FunctionEnd

Function un.Unsafe
  MessageBox MB_ICONSTOP|MB_OK "$(RemoveError)" /SD IDOK
  SetErrorLevel 20
  Abort
FunctionEnd

; $R0 is a trusted relative name appended to a pre-checked absolute root.
; Errors 2 and 3 mean the entry is already gone.
Function un.Attributes
  System::Call 'kernel32::GetFileAttributesW(w R0)i.r0 ?e'
  Pop $1
  StrCmp $0 -1 0 Done
  StrCmp $1 2 Done
  StrCmp $1 3 Done
  Call un.Unsafe
Done:
FunctionEnd

Function un.CheckFolder
  Call un.Attributes
  StrCmp $0 -1 Done
  IntOp $0 $0 & 0x410
  StrCmp $0 16 Done
  Call un.Unsafe
Done:
FunctionEnd

Function un.RemoveFile
  Call un.Attributes
  StrCmp $0 -1 Done
  ; Preserve directories, reparse points and locally edited files.
  IntOp $0 $0 & 0x410
  StrCmp $0 0 0 Done
  Call un.Hash
  StrCmp $R2 "" Failure
  StrCmp $R1 $R2 0 Done
  ClearErrors
  Delete "$R0"
  IfErrors Failure Done
Failure:
  Call un.Unsafe
Done:
FunctionEnd

Section "Uninstall"
  Call un.CheckRoot
  StrCmp $R9 1 0 Unsafe
  StrCpy $R0 "$INSTDIR\${MANIFEST}"
  Call un.Hash
  StrCmp $R2 "${MANIFEST_HASH}" 0 Unsafe
  ; NSIS runs a temporary copy. Refuse to remove a replaced uninstaller.
  StrCpy $R0 "$EXEPATH"
  Call un.Hash
  StrCmp $R2 "" Unsafe
  StrCpy $R1 $R2
  StrCpy $R0 "$INSTDIR\${UNINSTALLER}"
  Call un.Hash
  StrCmp $R1 $R2 0 Unsafe
  !insertmacro CheckFolders
  SetOutPath "$TEMP"
  !insertmacro RemoveFiles
  ClearErrors
  Delete "$INSTDIR\${UNINSTALLER}"
  IfErrors Unsafe
  Delete "$INSTDIR\${MANIFEST}"
  IfErrors Unsafe
  ; Never recurse. A nonempty directory containing user data stays in place.
  RMDir "$INSTDIR"
  SetErrorLevel 0
  Goto Done
Unsafe:
  Call un.Unsafe
Done:
SectionEnd
