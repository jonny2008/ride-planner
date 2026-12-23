; Installed as Legroom in 0.8.0, LegRoom since. Windows treats the two as the same name, so an update would leave the old
; spelling under the icon. Renaming twice puts it right, and does nothing where there is no shortcut.
!macro respell LINK
  ${if} ${FileExists} "${LINK}"
    Rename "${LINK}" "${LINK}.new"
    Rename "${LINK}.new" "${LINK}"
  ${endIf}
!macroend
!macro customInstall
  !insertmacro respell "$newDesktopLink"
  !insertmacro respell "$newStartMenuLink"
!macroend
