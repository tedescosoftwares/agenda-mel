const base = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

export function CalendarIcon(props) {
  return (
    <svg {...base} {...props}>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18" />
      <path d="M8 3v4" />
      <path d="M16 3v4" />
    </svg>
  )
}

export function SparkleIcon(props) {
  return (
    <svg {...base} {...props}>
      <path d="M12 3l1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9z" />
    </svg>
  )
}

export function ClockIcon(props) {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

export function UsersIcon(props) {
  return (
    <svg {...base} {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16.5 14.5c2.6 0.4 4.5 2.7 4.5 5.5" />
    </svg>
  )
}

export function ChevronIcon(props) {
  return (
    <svg {...base} width={18} height={18} {...props}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

export function SearchIcon(props) {
  return (
    <svg {...base} width={18} height={18} {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  )
}

export function TeamIcon(props) {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="7" r="3.2" />
      <path d="M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <path d="M4.5 11.5a2.2 2.2 0 1 0 0-4.4" />
      <path d="M19.5 11.5a2.2 2.2 0 1 1 0-4.4" />
    </svg>
  )
}

export function LinkIcon(props) {
  return (
    <svg {...base} {...props}>
      <path d="M10 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1" />
      <path d="M14 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" />
    </svg>
  )
}

export function BellIcon(props) {
  return (
    <svg {...base} {...props}>
      <path d="M6 9a6 6 0 0 1 12 0c0 4 1.2 5.5 2 6.5H4c.8-1 2-2.5 2-6.5z" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  )
}

export function GraficoIcon(props) {
  return (
    <svg {...base} {...props}>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M22 20H2" />
    </svg>
  )
}

export function VoltarIcon(props) {
  return (
    <svg {...base} {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
    </svg>
  )
}

// 5.80: o logo oficial da MIMO, traçado da arte da marca (o mesmo de public/mimo-logo.svg e public/mimo-pro-logo.svg):
// "mimo" em vinho, o coração com o laço em rosa por cima e, no "pro" (salão e profissional), o "pro" rosa embaixo.
// Desenhado aqui para sair nítido em qualquer tamanho e sem pedir arquivo. As três formas são preenchidas (fill).
// LOGO_CORACAO e LOGO_RABO são o coração pequeno dos ícones (menus, selos, ícone do app), em traço.
export const LOGO_CORACAO = 'M107 31 C94 14 65 19 65 45 C65 71 107 90 107 90 C107 90 149 71 149 45 C149 19 120 14 107 31 Z'
export const LOGO_RABO = 'M107 90 C129 94 148 104 166 118'
const LOGO_MIMO = 'M16899 28440 c-436 -86 -726 -322 -864 -705 -155 -429 -78 -843 220 -1173 87 -96 296 -244 378 -267 12 -4 45 -15 72 -25 164 -60 199 -65 415 -65 221 0 256 7 451 80 256 98 556 419 625 669 8 28 21 76 29 106 61 224 18 605 -86 770 -5 8 -15 26 -21 40 -38 79 -175 249 -234 290 -12 8 -58 43 -104 78 -136 103 -199 134 -390 188 -122 35 -354 42 -491 14z M33920 25430 c-53 -4 -127 -12 -165 -18 -39 -6 -101 -14 -140 -17 -38 -4 -90 -11 -115 -16 -25 -6 -85 -17 -135 -24 -117 -19 -375 -77 -410 -93 -11 -6 -92 -33 -180 -62 -223 -72 -293 -101 -540 -223 -292 -144 -376 -196 -645 -399 -179 -134 -550 -505 -550 -549 0 -6 -17 -32 -37 -58 -222 -274 -433 -709 -542 -1116 -12 -44 -28 -102 -36 -130 -72 -256 -98 -861 -51 -1180 9 -55 20 -131 26 -170 60 -412 265 -918 524 -1290 42 -60 93 -135 113 -165 69 -105 363 -414 479 -504 220 -170 343 -255 459 -317 44 -23 114 -61 155 -83 615 -335 1310 -490 2195 -490 519 0 1009 57 1350 159 44 13 109 31 144 39 66 17 259 82 346 117 28 12 64 26 80 32 177 69 567 291 740 421 496 373 833 788 1049 1291 26 61 54 124 61 140 81 178 133 372 200 745 55 308 57 792 4 1028 -5 26 -16 85 -24 132 -19 121 -84 384 -101 411 -4 6 -10 25 -15 43 -22 86 -60 176 -163 386 -54 112 -211 371 -269 446 -166 212 -219 273 -343 394 -146 142 -245 230 -304 270 -19 14 -60 44 -89 68 -59 48 -239 169 -287 194 -16 8 -45 24 -64 35 -47 26 -111 59 -256 132 -113 56 -145 70 -234 101 -19 7 -48 19 -65 26 -49 22 -169 62 -355 119 -181 56 -573 131 -780 150 -36 3 -132 12 -215 20 -158 16 -637 18 -815 5z m690 -544 c378 -86 682 -320 929 -714 39 -62 71 -114 71 -116 0 -3 22 -51 49 -108 149 -316 243 -633 319 -1083 73 -426 79 -1281 12 -1670 -6 -33 -15 -87 -21 -120 -17 -107 -88 -417 -123 -540 -67 -233 -230 -620 -290 -692 -14 -17 -26 -35 -26 -39 0 -35 -169 -253 -290 -374 -120 -121 -265 -230 -304 -230 -4 0 -37 -14 -74 -32 -257 -120 -577 -142 -897 -61 -208 53 -469 223 -624 407 -38 46 -76 90 -83 97 -79 79 -293 508 -372 744 -21 61 -41 119 -46 130 -12 28 -63 243 -104 430 -52 244 -106 782 -106 1060 0 435 77 1033 175 1370 8 28 26 91 41 140 30 103 45 148 74 225 12 30 27 71 34 90 38 101 177 363 253 475 66 97 85 121 161 200 94 99 274 245 300 245 5 0 21 9 35 20 84 66 195 107 402 150 110 23 398 21 505 -4z M27275 25360 c-157 -16 -412 -71 -555 -122 -47 -16 -101 -33 -120 -37 -19 -4 -44 -12 -55 -18 -11 -6 -47 -23 -80 -38 -155 -69 -273 -136 -473 -268 -151 -100 -396 -322 -597 -542 -70 -77 -134 -141 -142 -143 -23 -6 -40 16 -83 105 -170 349 -510 672 -896 849 -170 78 -457 154 -654 174 -380 39 -758 10 -1065 -81 -38 -11 -95 -27 -125 -36 -43 -12 -208 -78 -340 -136 -36 -16 -209 -115 -249 -142 -24 -16 -56 -37 -71 -45 -104 -58 -302 -228 -495 -426 -94 -96 -175 -174 -181 -174 -7 0 -13 39 -16 108 -10 194 -57 356 -152 519 -17 30 -145 162 -185 192 -42 31 -186 101 -231 113 -125 32 -181 39 -415 44 -246 7 -629 -7 -739 -27 -28 -4 -100 -16 -161 -25 -324 -47 -408 -126 -309 -290 81 -131 113 -217 161 -424 27 -115 27 -115 32 -2690 6 -2575 6 -2575 29 -2665 57 -218 166 -335 367 -393 151 -43 203 -46 870 -38 630 7 630 7 672 32 24 13 48 34 54 45 7 15 10 594 10 2047 -1 1228 3 2059 9 2107 31 263 69 434 136 610 42 110 56 135 174 310 136 201 436 390 691 435 35 7 89 16 119 22 130 23 401 -26 540 -99 113 -59 233 -158 299 -248 99 -132 111 -153 176 -300 37 -82 88 -276 109 -415 42 -268 47 -482 46 -2260 -1 -1605 2 -1742 29 -1850 39 -159 145 -300 263 -354 183 -83 149 -80 933 -77 680 2 680 2 721 26 72 42 79 61 74 205 -12 330 -5 3967 8 4070 12 93 47 282 71 380 137 568 603 960 1141 960 144 0 364 -45 410 -85 8 -7 26 -16 40 -20 14 -4 32 -13 40 -20 8 -7 36 -24 62 -39 182 -105 370 -402 442 -698 74 -311 75 -347 76 -2364 0 -1835 -1 -1783 52 -1959 38 -125 86 -204 176 -290 46 -43 205 -123 269 -135 27 -4 82 -15 123 -23 236 -47 1057 -24 1362 38 176 36 198 43 235 80 43 43 42 65 -8 144 -72 118 -90 155 -119 247 -67 214 -63 107 -70 2214 -6 1905 -6 1905 -33 2094 -15 105 -31 204 -36 220 -5 17 -12 49 -16 71 -3 22 -12 63 -20 90 -8 28 -19 70 -25 95 -11 43 -71 203 -89 238 -5 9 -14 28 -20 42 -123 274 -409 585 -706 767 -238 146 -442 219 -785 284 -127 23 -548 35 -705 19z M13500 25239 c-83 -5 -196 -19 -265 -33 -523 -109 -861 -264 -1255 -577 -52 -41 -106 -82 -119 -91 -41 -29 -187 -175 -353 -355 -190 -207 -188 -206 -246 -100 -91 165 -306 406 -475 532 -155 116 -433 262 -582 306 -33 10 -91 27 -130 39 -38 11 -117 30 -175 40 -58 11 -111 22 -119 25 -22 8 -473 44 -501 39 -14 -2 -103 -8 -199 -14 -284 -17 -556 -79 -898 -204 -83 -30 -330 -155 -403 -203 -41 -27 -104 -66 -140 -88 -200 -119 -579 -453 -663 -586 -33 -51 -99 -25 -84 32 16 62 -54 322 -124 461 -63 124 -231 284 -369 353 -30 15 -66 33 -80 40 -188 97 -654 115 -969 39 -132 -33 -329 -93 -395 -122 -74 -32 -350 -174 -385 -198 -20 -13 -39 -24 -44 -24 -21 0 -215 -144 -298 -222 -98 -91 -56 -206 87 -242 55 -14 121 -62 214 -156 151 -151 210 -270 264 -530 36 -173 37 -200 37 -2121 0 -1151 4 -1931 9 -1988 35 -331 216 -524 540 -577 94 -15 173 -16 766 -10 707 6 705 6 761 59 43 41 46 63 28 207 -23 185 -23 3406 0 3640 18 182 51 359 85 460 172 502 461 780 945 909 182 48 452 49 587 1 32 -11 64 -20 72 -20 48 0 265 -141 374 -243 191 -178 317 -456 366 -807 8 -63 18 -133 22 -155 3 -22 9 -823 13 -1780 6 -1642 7 -1744 24 -1805 11 -36 23 -84 29 -108 19 -76 111 -194 193 -246 171 -109 186 -111 1035 -111 725 0 725 0 780 23 39 16 62 33 79 59 26 41 26 26 1 353 -19 245 -8 3638 13 3802 50 402 158 674 364 913 39 46 96 93 213 178 46 33 230 127 249 127 6 0 37 9 68 19 244 82 594 47 793 -80 322 -204 450 -413 540 -883 47 -248 49 -328 54 -2516 4 -1621 5 -1673 67 -2038 40 -243 56 -308 120 -507 21 -66 46 -142 54 -170 9 -27 23 -63 32 -80 8 -16 28 -64 43 -105 32 -86 66 -155 127 -257 24 -40 43 -76 43 -79 0 -4 19 -37 43 -73 23 -37 47 -74 52 -83 6 -9 47 -65 93 -124 224 -292 527 -543 842 -699 41 -20 86 -43 100 -50 151 -79 443 -180 654 -225 50 -11 97 -22 105 -25 9 -3 61 -12 116 -20 55 -8 131 -19 169 -25 102 -17 742 -7 864 13 318 53 478 117 483 191 8 111 -29 158 -145 181 -260 52 -532 159 -751 297 -328 205 -552 448 -742 806 -25 48 -50 94 -54 102 -21 39 -68 150 -83 195 -100 314 -140 488 -186 818 -40 290 -43 437 -50 2487 -5 1327 -11 2021 -18 2095 -47 467 -122 711 -331 1082 -76 135 -298 370 -436 460 -22 14 -58 38 -80 53 -38 25 -115 69 -219 124 -27 14 -55 26 -62 26 -8 0 -37 11 -66 24 -51 23 -122 50 -198 74 -206 66 -549 92 -920 71z M17010 25239 c-302 -19 -610 -69 -721 -117 -87 -38 -107 -102 -59 -189 77 -138 89 -162 118 -243 35 -99 56 -184 73 -295 10 -61 14 -699 19 -2625 6 -2545 6 -2545 36 -2640 38 -119 54 -150 116 -224 59 -72 174 -147 256 -168 153 -41 148 -41 823 -36 734 5 704 2 762 80 35 47 36 54 25 158 -7 59 -13 1124 -18 2825 -7 2894 -5 2736 -48 2906 -69 271 -271 471 -550 546 -110 30 -532 41 -832 22z'
const LOGO_LACO = 'M23315 33489 c-100 -11 -241 -38 -305 -60 -123 -41 -262 -99 -315 -131 -11 -7 -42 -26 -70 -43 -231 -138 -499 -398 -695 -675 -134 -190 -245 -387 -310 -550 -98 -247 -156 -370 -173 -370 -22 0 -33 18 -106 163 -244 483 -635 880 -1036 1049 -322 136 -597 157 -1010 77 -278 -54 -679 -339 -859 -610 -73 -110 -179 -319 -200 -395 -8 -27 -25 -78 -39 -114 -22 -58 -31 -101 -68 -310 -42 -245 -31 -464 42 -805 159 -754 720 -1618 1507 -2324 159 -142 455 -377 647 -513 200 -141 707 -448 741 -448 16 0 104 -63 104 -75 0 -28 -307 -237 -580 -394 -41 -24 -87 -52 -102 -62 -15 -11 -32 -19 -38 -19 -6 0 -45 -17 -88 -39 -42 -21 -88 -42 -102 -46 -14 -4 -72 -30 -130 -57 -111 -53 -285 -122 -385 -153 -147 -47 -191 -203 -84 -299 36 -34 44 -36 104 -36 156 0 628 144 921 281 431 201 703 351 938 518 117 83 125 85 246 37 147 -59 543 -162 765 -201 44 -8 105 -19 135 -25 211 -40 722 -63 913 -41 56 6 143 16 192 22 313 36 763 151 1040 267 28 11 100 39 160 62 210 78 926 436 1075 536 19 13 40 24 46 24 6 0 22 8 35 18 24 19 373 201 569 298 58 28 170 77 250 109 79 32 151 61 160 66 8 5 56 23 105 40 548 189 1162 228 1635 103 52 -14 119 -32 148 -40 62 -16 316 -129 351 -156 13 -10 28 -18 33 -18 13 0 116 -70 243 -166 148 -111 297 -258 386 -379 67 -91 209 -309 209 -321 0 -3 16 -30 35 -60 19 -30 35 -58 35 -62 0 -4 19 -52 43 -107 24 -55 51 -129 61 -165 10 -36 29 -99 42 -142 13 -42 26 -100 30 -130 24 -184 215 -265 342 -145 67 64 79 144 52 344 -70 504 -291 1007 -619 1412 -152 188 -550 518 -686 570 -5 2 -41 23 -80 46 -114 68 -315 150 -455 185 -25 6 -61 15 -80 20 -482 122 -996 120 -1555 -6 -309 -69 -817 -271 -1155 -459 -58 -32 -127 -69 -155 -82 -27 -13 -63 -31 -80 -39 -175 -92 -240 -128 -295 -162 -93 -58 -310 -182 -415 -238 -49 -26 -130 -69 -180 -96 -153 -82 -344 -178 -396 -198 -27 -11 -81 -35 -121 -54 -40 -19 -98 -44 -128 -56 -30 -12 -100 -40 -155 -62 -55 -22 -156 -55 -225 -73 -69 -19 -145 -41 -170 -49 -25 -8 -101 -24 -170 -36 -69 -11 -141 -25 -160 -30 -163 -42 -756 -36 -970 10 -25 5 -99 21 -165 35 -261 54 -304 83 -223 146 129 102 485 443 636 609 47 52 119 129 159 170 72 75 231 267 321 388 26 35 66 89 90 120 23 32 54 73 67 92 14 19 42 58 62 87 251 349 539 849 693 1203 23 52 50 113 60 135 39 83 121 318 193 555 171 558 194 1166 58 1554 -12 33 -21 66 -21 75 0 19 -69 166 -129 276 -174 317 -569 580 -921 615 -159 15 -202 17 -275 9z m260 -651 c253 -85 420 -333 484 -719 45 -273 -41 -824 -194 -1229 -13 -36 -43 -117 -65 -180 -23 -63 -56 -147 -75 -187 -19 -39 -35 -76 -35 -82 0 -18 -149 -318 -223 -451 -39 -69 -82 -147 -97 -175 -38 -69 -198 -326 -299 -478 -107 -162 -235 -336 -391 -532 -52 -66 -125 -159 -162 -206 -63 -82 -220 -250 -443 -475 -55 -55 -141 -143 -192 -195 -173 -176 -177 -178 -251 -140 -20 11 -66 34 -102 51 -36 18 -92 48 -125 68 -211 126 -414 253 -470 293 -40 30 -230 171 -357 265 -136 102 -659 612 -746 729 -26 34 -83 107 -127 161 -44 55 -89 113 -101 129 -11 17 -47 68 -79 115 -32 47 -76 107 -97 133 -38 46 -188 302 -188 321 0 5 -6 17 -13 25 -8 9 -40 72 -72 141 -31 69 -64 139 -72 155 -29 58 -106 312 -147 485 -109 453 -6 959 256 1262 31 36 177 134 252 169 216 101 504 87 751 -36 255 -126 492 -380 702 -748 47 -83 152 -316 172 -382 7 -22 20 -58 30 -80 11 -22 24 -62 31 -90 7 -27 19 -72 27 -100 22 -73 39 -155 63 -295 28 -162 24 -152 73 -201 105 -105 223 -116 337 -30 81 61 78 53 131 376 5 33 16 83 24 110 8 28 26 100 41 160 14 61 41 160 59 220 18 61 36 123 39 138 4 16 25 70 47 120 22 51 44 101 49 112 175 421 448 821 692 1016 157 126 172 136 256 178 237 119 417 142 607 79z'
const LOGO_PRO = 'M28830 17713 c-392 -40 -818 -231 -1041 -467 -56 -60 -63 -53 -75 84 -22 279 -373 439 -660 300 -116 -56 -177 -141 -191 -270 -5 -41 -9 -1148 -9 -2460 1 -2385 1 -2385 33 -2446 105 -201 318 -279 558 -205 99 30 180 104 232 209 38 76 38 76 43 951 3 482 7 877 8 879 8 9 52 -1 63 -15 96 -115 422 -315 651 -398 50 -19 173 -47 303 -71 108 -20 435 -14 550 9 39 8 97 18 130 22 74 9 309 86 390 128 132 68 261 142 285 162 14 12 39 30 55 40 39 24 197 161 256 222 49 50 209 259 209 271 0 4 16 32 35 62 34 52 68 119 122 240 14 30 33 73 43 95 32 69 88 293 112 445 47 300 -17 749 -150 1045 -20 44 -41 87 -47 95 -7 8 -15 24 -19 34 -37 104 -209 341 -340 469 -291 284 -507 406 -931 523 -130 37 -468 62 -615 47z m216 -782 c83 -10 296 -68 374 -102 212 -93 478 -375 560 -594 12 -33 28 -71 35 -85 19 -36 45 -134 57 -210 15 -95 5 -404 -15 -460 -8 -25 -18 -61 -22 -80 -4 -19 -14 -44 -21 -55 -8 -11 -14 -25 -14 -33 0 -21 -129 -252 -174 -311 -312 -411 -940 -558 -1396 -326 -147 75 -314 208 -421 335 -53 64 -169 276 -169 312 0 7 -12 47 -25 88 -83 250 -75 462 30 775 40 120 56 148 161 293 86 117 141 169 258 246 281 183 494 240 782 207z M35585 17714 c-16 -3 -86 -12 -155 -20 -69 -9 -143 -19 -165 -24 -86 -19 -353 -118 -425 -158 -8 -5 -64 -35 -125 -67 -108 -57 -206 -121 -256 -167 -14 -13 -45 -41 -70 -63 -89 -78 -255 -271 -324 -376 -105 -160 -145 -226 -145 -239 0 -6 -13 -42 -29 -78 -16 -37 -37 -92 -46 -122 -9 -30 -23 -68 -31 -85 -63 -139 -91 -625 -54 -925 9 -74 80 -317 101 -345 4 -5 23 -50 43 -100 20 -49 46 -106 58 -125 12 -19 33 -57 48 -85 171 -322 580 -665 968 -812 140 -53 186 -64 472 -112 436 -73 812 2 1306 258 160 83 453 356 574 536 18 28 42 62 52 77 85 126 193 346 223 453 7 28 25 93 40 145 81 295 68 768 -30 1040 -7 19 -27 76 -45 125 -207 582 -737 1054 -1370 1219 -135 35 -510 66 -615 50z m429 -821 c290 -82 470 -222 685 -533 64 -92 130 -304 151 -486 43 -378 -78 -721 -350 -994 -145 -146 -282 -219 -551 -292 -209 -56 -605 0 -789 114 -121 74 -157 103 -266 214 -329 336 -419 771 -257 1244 87 255 186 388 420 561 263 196 639 263 957 172z M33150 17704 c-311 -45 -451 -111 -682 -325 -109 -101 -123 -104 -133 -32 -16 113 -56 184 -142 249 -162 124 -457 102 -594 -43 -90 -96 -83 20 -89 -1498 -7 -1782 -4 -1941 33 -2017 66 -135 185 -193 393 -193 185 0 293 62 372 210 27 50 27 50 33 995 7 1251 6 1240 219 1555 39 57 169 156 275 210 128 65 227 93 369 101 176 11 254 48 312 147 88 151 70 467 -32 557 -81 71 -206 102 -334 84z'
export const LOGO_ROSA = '#F8195E'
export const LOGO_VINHO = '#53071A'
//   pro      a variante MIMO Pro (área do salão e da profissional)
//   altura   em px (a largura segue a proporção)
//   claro    "mimo" em branco, para fundo escuro ou rosa
export function LogoMimo({ pro = false, altura = 32, claro = false, className = '', ...props }) {
  const h = pro ? 220.8 : 181.7
  return (
    <svg viewBox={`37.7 93 349.7 ${h}`} height={altura} width={Math.round((altura * 349.7) / h)} role="img" aria-label={pro ? 'MIMO Pro' : 'MIMO'}
      className={'logo-mimo' + (className ? ' ' + className : '')} {...props}>
      <g transform="translate(0,432) scale(0.01,-0.01)">
        <path d={LOGO_MIMO} fill={claro ? '#ffffff' : LOGO_VINHO} />
        <path d={LOGO_LACO} fill={claro ? '#FF4D85' : LOGO_ROSA} />
        {pro && <path d={LOGO_PRO} fill={claro ? '#FF4D85' : LOGO_ROSA} />}
      </g>
    </svg>
  )
}

// o coração do logo oficial, sozinho (ícone pequeno: menus, selos, "feito com MIMO")
export function MarcaIcon({ id: _id, cor = LOGO_ROSA, grosso = false, ...props }) {
  return (
    <svg viewBox="67 13 112 112" width={28} height={24} fill="none" aria-hidden="true" {...props}>
      <g transform="translate(8,0)">
        <path d={LOGO_CORACAO} stroke={cor} strokeWidth={grosso ? 10 : 7} strokeLinejoin="round" />
        <path d={LOGO_RABO} stroke={cor} strokeWidth={grosso ? 9 : 6} strokeLinecap="round" />
      </g>
    </svg>
  )
}

// antes era o "mimo" escrito com a fonte do site; agora é o logo oficial inteiro (tamanho em rem, como era)
export function Wordmark({ tamanho = 2.4, pro = false, ...props }) {
  return <LogoMimo pro={pro} altura={Math.round(tamanho * 16 * 1.15)} {...props} />
}

export function HeartIcon({ cheio = false, ...props }) {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill={cheio ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" {...props}>
      <path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 8.2a4.3 4.3 0 0 1 7.5 2.3c0 5.4-7.5 10-7.5 10Z" />
    </svg>
  )
}

export function StarIcon({ cheio = true, ...props }) {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill={cheio ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 17l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8Z" />
    </svg>
  )
}

export function VoltarSetaIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M15 5.5 8.5 12l6.5 6.5" />
    </svg>
  )
}

export function CalendarioCheckIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4M9 15l2 2 4-4.2" />
    </svg>
  )
}

export function QrIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" />
    </svg>
  )
}

export function CompartilharIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M12 3.5v11M8 7.5l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    </svg>
  )
}

export function CopiarIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </svg>
  )
}

export function HomeIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M3.5 10.4 12 3.6l8.5 6.8V20a1 1 0 0 1-1 1h-4.6v-6.1H9.1V21H4.5a1 1 0 0 1-1-1Z" />
    </svg>
  )
}

export function PessoaIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 20.2c.6-3.6 3.6-5.8 7.2-5.8s6.6 2.2 7.2 5.8" />
    </svg>
  )
}

export function MaisIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor"
      strokeWidth={2.4} strokeLinecap="round" aria-hidden="true" {...props}>
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  )
}

// ---- ícones do painel da plataforma (056) ----
export function MailIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>)
}
export function WhatsIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M4 20l1.3-3.9A8 8 0 1 1 8.2 19.2L4 20z" /><path d="M9.5 9.5c0 3 2 5 5 5l1-1.2-1.6-1-1 .7c-.9-.4-1.5-1-1.9-1.9l.7-1-1-1.6-1.2 1z" /></svg>)
}
export function ListaIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M9 6h11M9 12h11M9 18h11" /><path d="m4 6 1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" /></svg>)
}
export function EngrenagemIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>)
}
export function PredioIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M3 21h18M5 21V8l7-4 7 4v13" /><path d="M9 21v-5h6v5M9 11h.01M15 11h.01M12 11h.01" /></svg>)
}
export function ConviteIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M19 8v6M16 11h6" /></svg>)
}
export function TendenciaIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M3 17 9 11l4 4 8-8" /><path d="M15 7h6v6" /></svg>)
}
export function PulsoIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M3 12h4l2-6 4 12 2-6h6" /></svg>)
}
export function AlertaIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></svg>)
}
export function SetaIcon(props) {
  return (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M5 12h14M13 6l6 6-6 6" /></svg>)
}
export function MegafoneIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15 9.5a3 3 0 0 1 0 5" /><path d="M18 7a7 7 0 0 1 0 10" /><path d="M7 14v5" /></svg>)
}
export function InstagramIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.3" cy="6.7" r="0.9" fill="currentColor" stroke="none" /></svg>)
}
export function CameraIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>)
}
export function EscudoIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6z" /><path d="m9 12 2 2 4-4" /></svg>)
}
export function PinoIcon(props) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg>)
}
