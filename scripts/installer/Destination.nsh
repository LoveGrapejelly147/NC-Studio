; SPDX-License-Identifier: GPL-3.0-or-later
; GUI preflight is read-only. Deployment may create missing ancestors, but
; always claims the final directory with one exclusive CreateDirectory call.
Var PathIssue
Var PathStatus
Var MakeParents
Var ConfirmedPath

Function InspectPath
  StrCpy $PathStatus "invalid"
  StrCpy $PathIssue "$(BadPath)"
  StrLen $0 $INSTDIR
  IntCmp $0 3 0 Stop 0
  IntCmp $0 ${MAX_ROOT} 0 0 TooLong
  StrCpy $0 $INSTDIR 2 1
  StrCmp $0 ":\" 0 Stop
  StrCpy $0 $INSTDIR 3
  System::Call 'kernel32::GetDriveTypeW(w r0)i.r1'
  StrCmp $1 2 Local
  StrCmp $1 3 0 Stop
Local:
  StrCpy $0 "$INSTDIR"
  System::Call 'kernel32::GetFullPathNameW(w r0,i 260,w .r1,p 0)i.r2'
  StrCmp $2 0 Stop
  StrCmp $1 $INSTDIR 0 Stop
  StrLen $4 $INSTDIR
  IntCmp $4 3 Exists Stop 0
  StrCpy $3 $INSTDIR 1 -1
  StrCmp $3 "\" 0 Scan
  StrCpy $INSTDIR $INSTDIR -1
  IntOp $4 $4 - 1
Scan:
  ; Examine each component before descending. Do not follow a junction,
  ; symbolic link or other reparse point to inspect or create its children.
  StrCpy $2 3
NextChar:
  StrCpy $3 $INSTDIR 1 $2
  StrCmp $3 "" Inspect
  StrCmp $3 "\" Inspect
  StrCmp $3 ":" Stop
  StrCmp $3 "*" Stop
  StrCmp $3 "?" Stop
  StrCmp $3 "|" Stop
  StrCmp $3 "<" Stop
  StrCmp $3 ">" Stop
  StrCmp $3 '$\"' Stop
ContinueScan:
  IntOp $2 $2 + 1
  Goto NextChar
Inspect:
  StrCpy $0 $INSTDIR $2
  StrCpy $3 $0 1 -1
  StrCmp $3 "." Stop
  StrCmp $3 " " Stop
  StrCmp $3 "\" Stop
  System::Call 'kernel32::GetFileAttributesW(w r0)i.r1 ?e'
  Pop $5
  StrCmp $1 -1 Missing
CheckAttributes:
  IntOp $3 $1 & 0x400
  StrCmp $3 0 0 Linked
  IntOp $3 $1 & 0x10
  StrCmp $3 0 IsFile
  StrCmp $2 $4 Exists ContinueScan
Missing:
  StrCmp $5 2 NotFound
  StrCmp $5 3 NotFound
  StrCmp $5 5 Access Stop
NotFound:
  StrCmp $2 $4 Fresh
  StrCmp $MakeParents 1 0 ContinueScan
  System::Call 'kernel32::CreateDirectoryW(w r0,p 0)i.r1'
  StrCmp $1 1 0 Access
  System::Call 'kernel32::GetFileAttributesW(w r0)i.r1'
  StrCmp $1 -1 Access CheckAttributes
Exists:
  StrCpy $PathStatus "exists"
  StrCpy $PathIssue "$(FolderBusy)"
  Return
Fresh:
  StrCpy $PathStatus "fresh"
  StrCpy $PathIssue ""
  Return
TooLong:
  StrCpy $PathIssue "$(LongPath)"
  Return
Linked:
  StrCpy $PathIssue "$(LinkInPath)"
  Return
IsFile:
  StrCpy $PathIssue "$(BlockedFile)"
  Return
Access:
  StrCpy $PathIssue "$(NoAccess)"
Stop:
FunctionEnd

Function CheckDestination
  StrCpy $ConfirmedPath ""
  StrCpy $MakeParents 0
  Call InspectPath
  StrCmp $PathStatus "fresh" Ready
  StrCmp $PathStatus "exists" 0 Explain
  Call SuggestFolder
  StrCmp $R8 "" Explain
  StrCpy $R7 $INSTDIR
  StrCpy $INSTDIR $R8
  Call InspectPath
  StrCmp $PathStatus "fresh" Offer
  StrCpy $INSTDIR $R7
  Goto Explain
Offer:
  MessageBox MB_ICONQUESTION|MB_YESNO|MB_DEFBUTTON2 "$(FolderOffer)$\r$\n$\r$\n$INSTDIR" /SD IDNO IDYES Ready
  StrCpy $INSTDIR $R7
  Abort
Explain:
  MessageBox MB_ICONEXCLAMATION|MB_OK "$PathIssue$\r$\n$\r$\n$INSTDIR" /SD IDOK
  Abort
Ready:
  ; The standard directory page can copy its original edit text back to
  ; INSTDIR after the leave handler. Keep the exact path the user approved.
  StrCpy $ConfirmedPath "$INSTDIR"
FunctionEnd

; NSIS can discard an invalid /D= argument and silently substitute InstallDir.
; Never deploy to that fallback. Compare the original Unicode command line
; against the resolved value before any folder is created. Do not persist it.
Function CheckSilentTarget
  System::Call 'kernel32::GetCommandLineW()p.r0'
  StrCmp $0 0 RefuseSilent
  System::Call 'kernel32::lstrlenW(p r0)i.r1'
  IntCmp $1 ${NSIS_MAX_STRLEN} RefuseSilent 0 RefuseSilent
  System::Call 'kernel32::GetCommandLineW()w.r0'
  StrCpy $1 0
ScanArgs:
  StrCpy $2 $0 4 $1
  StrCmp $2 "" RefuseSilent
  StrCmp $2 " /D=" FoundArg
  IntOp $1 $1 + 1
  Goto ScanArgs
FoundArg:
  IntOp $1 $1 + 4
  StrCpy $2 $0 "" $1
  StrCmp $2 "" RefuseSilent
  StrCmp $2 $INSTDIR ExactMatch
RefuseSilent:
  SetErrorLevel 10
  Abort
ExactMatch:
FunctionEnd

Function ReserveDestination
  IfSilent SilentRequest
  StrCpy $INSTDIR "$ConfirmedPath"
  Goto Preflight
SilentRequest:
  Call CheckSilentTarget
Preflight:
  StrCpy $MakeParents 0
  Call InspectPath
  StrCmp $PathStatus "fresh" 0 Refuse
  StrCpy $MakeParents 1
  Call InspectPath
  StrCmp $PathStatus "fresh" 0 Refuse
  StrCpy $0 $INSTDIR
  System::Call 'kernel32::CreateDirectoryW(w r0,p 0)i.r1 ?e'
  Pop $2
  StrCmp $1 1 Claimed
  StrCpy $PathIssue "$(FolderBusy)"
  StrCmp $2 183 Refuse
  StrCpy $PathIssue "$(NoAccess)"
  Goto Refuse
Claimed:
  StrCpy $MakeParents 0
  Call InspectPath
  StrCmp $PathStatus "exists" Reserved
  StrCmp $PathStatus "invalid" Refuse
  StrCpy $PathIssue "$(FolderBusy)"
Refuse:
  MessageBox MB_ICONSTOP|MB_OK "$PathIssue$\r$\n$\r$\n$INSTDIR" /SD IDOK
  SetErrorLevel 10
  Abort
Reserved:
FunctionEnd
