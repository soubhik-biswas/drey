# Component specs

All sizes in px at 1x. Built on shadcn/ui with Base UI primitives, re-themed with `tokens.css`. Spacing follows the 4 px scale.

## Button

Base: shadcn/ui Button

| Property | Value |
|---|---|
| Height | 32 sm · 40 default · 48 lg |
| Padding x | 12 · 16 · 22 |
| Radius | 8 · 10 · 12 |
| Type | 600, 13 · 14 · 15 px |
| Gap icon to label | 8 |
| Icon | 16 |
| Variants | primary (action), default (surface + line-strong), ghost, danger |
| States | hover: action-hover or sunken; pressed: scale .98; focus: focus ring; disabled: 45% opacity, no pointer |

## Icon button

Base: shadcn/ui Button size=icon

| Property | Value |
|---|---|
| Size | 40 × 40, 32 × 32 dense |
| Radius | 10 |
| Icon | 18 |
| Hit area | at least 44 × 44 on touch |

## Input

Base: shadcn/ui Input

| Property | Value |
|---|---|
| Height | 40 |
| Padding x | 12 |
| Radius | 10 |
| Border | 1 px line-strong; focus ring, not a border colour change |
| Label | 600 13 px, 6 below |
| Hint and error | 13 px muted / bad, 6 above |

## Checkbox, radio, switch

Base: shadcn/ui Checkbox, RadioGroup, Switch

| Property | Value |
|---|---|
| Checkbox | 18, radius 5, border 1.6 |
| Radio | 18, dot 8 |
| Switch | 36 × 22, thumb 16, travel 14 |
| Motion | tick draws in 120 ms |

## Library row

Base: shadcn/ui Table, Data Table

| Property | Value |
|---|---|
| Height | 52 comfortable · 40 compact |
| Padding x | 16 |
| Columns | name fluid · access 200 · size 110 · modified 130 · actions 40 |
| File icon | 36, radius 9 |
| Selected | selected fill; checkbox appears on hover and on touch long-press |
| Name | middle ellipsis; full name in tooltip |

## Grid tile

Base: custom

| Property | Value |
|---|---|
| Columns | 6 desktop · 4 tablet · 3 phone |
| Gap | 16 · 12 · 4 |
| Thumbnail radius | 10 desktop, 4 phone |
| Name | 500 13 px, one line |
| Marks | top right, 8 inset |

## Sidebar

Base: shadcn/ui Sidebar

| Property | Value |
|---|---|
| Width | 248; rail 88 on tablet |
| Item | 40 high, radius 10, gap 12, icon 18 |
| Active | surface fill, ink 600, brass hand underline 56 |
| Section label | 600 11 px, 0.06 em tracking |
| Meter | 8 high, three segments |

## Top bar

Base: custom

| Property | Value |
|---|---|
| Height | 64 |
| Search | 440 wide, 40 high, radius 12, sunken |
| Avatar | 34 |

## Phone bars

Base: custom

| Property | Value |
|---|---|
| App bar | 56, title 600 22 px |
| Bottom bar | 80 including 22 safe area; 4 items |
| Upload button | 56, radius 18, 20 from right, 96 from bottom |

## Dialog

Base: shadcn/ui Dialog

| Property | Value |
|---|---|
| Width | 480 default · 560 wide · 720 picker |
| Padding | 28 |
| Radius | 20 |
| Title | 600 24 px |
| Buttons | right aligned, primary last |
| Rule | never stacked; a second question replaces the first |

## Sheet

Base: shadcn/ui Sheet / Drawer

| Property | Value |
|---|---|
| Phone | from bottom, radius 24, handle 40 × 5, snaps at half and full |
| Desktop | from right, 440 wide |

## Menu and palette

Base: shadcn/ui DropdownMenu, Command

| Property | Value |
|---|---|
| Menu | radius 14, padding 6, item 36 high, min 220 |
| Palette | 640 wide, input 52, item 40, 8 results then “More” |

## Toast

Base: Sonner

| Property | Value |
|---|---|
| Height | 48 min |
| Radius | 12 |
| Colours | ink fill, paper text |
| Undo | right, underlined, 6 s window with a bar |

## Badge, chip, mark

Base: shadcn/ui Badge

| Property | Value |
|---|---|
| Badge | 22 high, radius full, 600 12 px |
| Chip | 28 high, radius full, 500 13 px |
| Storage mark | 24 high, radius 6, 1.4 border in current colour, icon 16 |

## Banner

Base: shadcn/ui Alert

| Property | Value |
|---|---|
| Padding | 14 × 16 |
| Radius | 12 |
| Tones | info, ok, warn, bad tints |
| Icon | 18, top aligned |

## Focus

Base: all

| Property | Value |
|---|---|
| Ring | 2 px paper gap, then 2 px focus |
| Rule | only on keyboard focus (:focus-visible) |
