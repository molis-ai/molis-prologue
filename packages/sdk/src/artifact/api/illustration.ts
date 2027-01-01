// An explicit, DOM-free subpath. Importing the runtime does not load the drawing kit.
export { illustrationSkill, illustrationGuide } from "../core/illustration/lesson.js";
export {
  checkIllustration,
  illustrationTool,
  decodeVisual,
  visualStart,
  visualEnd,
} from "../core/illustration/block.js";
export { staticImage, validValues, restoreValues } from "../core/illustration/visual.js";
export { motion, at, type Motion, type Mark, type Track } from "../core/illustration/motion.js";
export type { Visual, VisualKind, Parameter, Values } from "../core/illustration/types.js";
