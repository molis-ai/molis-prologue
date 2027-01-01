export type Parameter =
  | { key: string; label: string; type: "option"; options: string[]; initial: string }
  | {
      key: string;
      label: string;
      type: "number";
      min: number;
      max: number;
      unit?: string;
      initial: number;
    }
  | { key: string; label: string; type: "boolean"; initial: boolean };
export type VisualKind = "svg" | "motion" | "web";
export type Values = Record<string, number | boolean | string>;
export type Visual = {
  values?: Values;
  v: 1;
  kind: VisualKind;
  after?: string;
  alt: string;
  refs: [];
  parameters: Parameter[];
  source: string;
};
