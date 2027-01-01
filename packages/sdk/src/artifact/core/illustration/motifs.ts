// Original small drawings in 120 × 80 local coordinates. No labels or page layout.
const tiledRoof = (tiles: string, light: string) => `
<path fill="#342d29" d="M4 24Q60 36 116 24L105 35H15Z"/>
<path fill="${tiles}" stroke="#67492f" stroke-width=".9" d="M2 19Q21 26 33 6H87Q99 26 118 19Q106 31 60 30Q14 31 2 19Z"/>
<path fill="none" stroke="${light}" stroke-width="1.3" d="M31 7H89M35 9L20 24M41 9L30 25M47 9L40 26M53 9L50 27M60 9V27M67 9L70 27M73 9L80 26M79 9L90 25M85 9L100 24M5 21Q16 31 60 30Q104 31 115 21"/>
<path fill="none" stroke="#734122" stroke-width="2" d="M27 2Q30 6 39 5H81Q90 6 93 2"/>
<path fill="#c9984a" d="M26 5L28 1L33 3V6ZM94 5L92 1L87 3V6Z"/>
<path stroke="#388078" stroke-width="3" d="M14 32H106"/>
<path stroke="#e4b96b" stroke-width="1.8" stroke-dasharray="3 4" d="M17 32H103"/>`;

const hall = `
<path fill="#63382e" opacity=".16" d="M5 65L106 57L120 77H18Z"/>
<path fill="#b7aaa0" d="M6 67L15 59H105L114 67V73H6Z"/>
<path fill="#f1e4c5" d="M6 67L15 59H105L114 67Z"/>
<path fill="#4b3027" d="M19 27H101V62H19Z"/>
<path fill="#884733" d="M22 40H98V61H22Z"/>
<path fill="#174849" d="M24 41H38V54H24ZM45 41H56V54H45ZM64 41H75V54H64ZM82 41H96V54H82Z"/>
<path stroke="#e1ab61" stroke-width=".85" d="M24 45H96M24 50H96M28 41V54M33 41V54M50 41V54M70 41V54M87 41V54M92 41V54"/>
<path stroke="#a9432b" stroke-width="5" d="M19 33V62M41 33V62M60 33V62M79 33V62M101 33V62"/>
<path stroke="#ed8b59" stroke-width="1" d="M17 36V61M39 36V61M58 36V61M77 36V61M99 36V61"/>
<path stroke="#d7a35f" stroke-width="2" d="M15 37H105M15 62H105"/>
<path fill="#eaddc3" stroke="#9f8a74" d="M46 63H74L83 79H37Z"/>
<path stroke="#aa957e" d="M45 66H75M43 69H77M41 72H79M40 75H80"/>
<path fill="none" stroke="#fff2d4" stroke-width="2" d="M35 77L44 63M85 77L76 63M6 67H34M86 67H114"/>
${tiledRoof("#c67829", "#ffcf77")}`;

const gate = `
<path fill="#90352a" d="M6 34H114V74H6Z"/>
<path fill="#b04732" d="M6 44H114V70H6Z"/>
<path fill="#7c3425" d="M38 74V56A22 19 0 0 1 82 56V74Z"/>
<path fill="#302923" d="M43 74V57A17 16 0 0 1 77 57V74Z"/>
<path fill="#d67d45" d="M43 74V56Q43 50 51 46V71ZM77 74V56Q77 50 69 46V71Z"/>
<path stroke="#e8a15b" stroke-width="1.6" stroke-dasharray="2 3" d="M47 53V70M73 53V70"/>
<path stroke="#d4b789" stroke-width="4" d="M4 73H39M81 73H116"/>
<path fill="#204842" stroke="#d29847" d="M49 30H71V38H49Z"/>
${tiledRoof("#976326", "#edb960")}`;

const pine = `
<path fill="#3f3429" d="M45 79L53 72L55 48Q42 21 69 12Q51 27 62 40L84 26L64 47L60 65L66 76L78 79L56 77Z"/>
<path fill="none" stroke="#584336" stroke-width="2.8" d="M58 56L33 39L19 41M40 43L37 27M56 28L75 18L95 19M61 63L82 49L102 45"/>
<path fill="none" stroke="#957959" stroke-width="1.2" d="M55 73L58 47L54 36M65 75L59 71"/>
<path fill="#214a43" d="M6 43Q10 28 27 32Q37 21 54 34L48 40L19 45ZM32 18Q43 11 51 12Q62 -3 77 8L91 15L77 22H41ZM67 33Q72 24 88 24Q96 16 111 30L97 35ZM70 54Q83 39 101 43L116 50L90 54Z"/>
<path fill="#527861" d="M7 39Q13 32 27 31Q37 22 48 31L34 35L23 33ZM40 15Q48 10 54 10Q64 0 79 11L68 10L57 16ZM73 30L87 24Q98 17 107 28L95 25L87 29ZM75 50Q87 40 105 44L87 46Z"/>
<path stroke="#97a570" stroke-width="1.5" stroke-dasharray="5 3 1 2" d="M14 37L40 30M52 13L70 8M83 27L99 25M84 46L101 44"/>`;

const skiff = `
<path fill="#425956" opacity=".24" d="M11 63Q51 76 108 64L84 72H29Z"/>
<path fill="#533d32" d="M1 47Q48 60 119 44L97 64Q36 71 17 61Z"/>
<path fill="none" stroke="#c08749" stroke-width="3" d="M4 49Q51 62 115 47"/>
<path fill="#97663c" d="M24 52Q29 8 57 21L82 32L78 53Z"/>
<path fill="#d6a15d" d="M24 52Q29 7 57 20L69 25Q48 24 45 54Z"/>
<path fill="#382f28" stroke="#e0b67a" stroke-width="2" d="M50 53Q52 11 77 29L86 51Z"/>
<path fill="none" stroke="#61452d" stroke-width="1.4" d="M31 53Q35 17 56 21M38 53Q42 18 62 23M71 33V49"/>
<path stroke="#815537" stroke-width="2.4" d="M89 31L110 75"/>
<path stroke="#9c7349" stroke-width="4" d="M106 67L111 78"/>`;

export const motifs = new Map([
  ["hall", { label: "金瓦朱柱厅堂与石阶，正面", svg: hall }],
  ["gate", { label: "琉璃顶朱墙拱门，正面", svg: gate }],
  ["pine", { label: "苍松，枝干斜出", svg: pine }],
  ["skiff", { label: "竹篷小舟，侧面", svg: skiff }],
]);
