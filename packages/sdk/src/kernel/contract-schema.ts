export type CanonicalJson =
  | null
  | boolean
  | number
  | string
  | readonly CanonicalJson[]
  | Readonly<{ readonly [key: string]: CanonicalJson }>;

export type JsonSchemaTypeName =
  | "null"
  | "boolean"
  | "object"
  | "array"
  | "number"
  | "integer"
  | "string";

export type JsonSchema = Readonly<{
  readonly $ref?: string;
  readonly $defs?: Readonly<{ readonly [name: string]: JsonSchema }>;
  readonly type?: JsonSchemaTypeName;
  readonly const?: CanonicalJson;
  readonly enum?: readonly CanonicalJson[];
  readonly allOf?: readonly JsonSchema[];
  readonly anyOf?: readonly JsonSchema[];
  readonly oneOf?: readonly JsonSchema[];
  readonly properties?: Readonly<{ readonly [name: string]: JsonSchema }>;
  readonly required?: readonly string[];
  readonly additionalProperties?: false | JsonSchema;
  readonly minProperties?: number;
  readonly maxProperties?: number;
  readonly prefixItems?: readonly JsonSchema[];
  readonly items?: false | JsonSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly uniqueItems?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
}>;

export interface ContractSchemaMetrics {
  readonly canonicalBytes: number;
  readonly maxDepth: number;
  readonly nodeCount: number;
  readonly propertyDeclarationCount: number;
  readonly maxRefHops: number;
}

export interface CompiledJsonSchemaV1 {
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly schemaCanonicalJson: string;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly metrics: ContractSchemaMetrics;
}
