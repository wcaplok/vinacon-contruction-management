import { z } from 'zod';

export function normalizeBooleanQueryParams(schema: z.ZodTypeAny, values: Record<string, string>): Record<string, unknown> {
  if (!(schema instanceof z.ZodObject)) return values;
  const shape = schema.shape as Record<string, z.ZodTypeAny>;

  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      let fieldSchema = shape[key];
      while (
        fieldSchema instanceof z.ZodOptional ||
        fieldSchema instanceof z.ZodNullable ||
        fieldSchema instanceof z.ZodDefault
      ) {
        if (fieldSchema instanceof z.ZodDefault) {
          fieldSchema = fieldSchema.removeDefault();
          continue;
        }
        fieldSchema = fieldSchema.unwrap();
      }
      if (fieldSchema instanceof z.ZodBoolean && (value === 'true' || value === 'false')) {
        return [key, value === 'true'];
      }
      return [key, value];
    }),
  );
}
