import { ToolError } from '../errors.ts';
import { randomBelow, type RandomSource } from '../random.ts';

export function randomPort(input: { min: number; max: number }, source: RandomSource): number {
  if (input.min > input.max) {
    throw new ToolError('invalid-range', 'The smallest port must not be above the largest port.', { field: 'max' });
  }
  return input.min + randomBelow(input.max - input.min + 1, source);
}
