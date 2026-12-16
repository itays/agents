import type { StandardSchemaWithJSON } from "@openai/agents"
import { Schema } from "effect"

/**
 * The Agents SDK accepts a Standard Schema only when it can both validate
 * synchronously and emit JSON Schema. Effect exposes those as two adapters.
 * Composing them gives one object with `~standard.validate` and
 * `~standard.jsonSchema`.
 */
export const agentSchema = <Encoded, Type>(
  schema: Schema.Codec<Type, Encoded>,
): StandardSchemaWithJSON<Encoded, Type> => {
  const standard = Schema.toStandardSchemaV1(schema)
  return Schema.toStandardJSONSchemaV1(standard) as StandardSchemaWithJSON<
    Encoded,
    Type
  >
}
