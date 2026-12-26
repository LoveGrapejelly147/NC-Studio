; SPDX-License-Identifier: GPL-3.0-or-later
; Called only for a canonical, verified local directory. The only free
; candidate is one reporting ERROR_FILE_NOT_FOUND under this parent.
Function SuggestFolder
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  StrCpy $R8 ""
  StrCpy $0 "$INSTDIR"
  StrLen $1 $0
  IntCmp $1 3 _sf_drive _sf_done 0
  StrCpy $3 "$0\${MANIFEST}"
  System::Call 'kernel32::GetFileAttributesW(w r3) i .r4 ?e'
  Pop $5
  IntCmp $4 -1 0 _sf_sibling _sf_sibling
  StrCmp $5 2 0 _sf_done

  StrCpy $3 "$0\${APP_EXE}"
  System::Call 'kernel32::GetFileAttributesW(w r3) i .r4 ?e'
  Pop $5
  IntCmp $4 -1 0 _sf_sibling _sf_sibling
  StrCmp $5 2 0 _sf_done


  StrCpy $0 "$0\"
_sf_drive:
  StrCpy $0 "$0NC-Studio-0.4.0"
  StrCpy $3 "$0"
  System::Call 'kernel32::GetFileAttributesW(w r3) i .r4 ?e'
  Pop $5
  IntCmp $4 -1 0 _sf_sibling _sf_sibling
  StrCmp $5 2 0 _sf_done
  StrCpy $R8 "$3"
  Goto _sf_done

_sf_sibling:
  StrCpy $2 2
_sf_suffix_loop:
  IntCmp $2 99 0 0 _sf_done
  StrCpy $3 "$0 ($2)"
  System::Call 'kernel32::GetFileAttributesW(w r3) i .r4 ?e'
  Pop $5
  IntCmp $4 -1 0 _sf_suffix_next _sf_suffix_next
  StrCmp $5 2 0 _sf_done
  StrCpy $R8 "$3"
  Goto _sf_done
_sf_suffix_next:
  IntOp $2 $2 + 1
  Goto _sf_suffix_loop

_sf_done:
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
