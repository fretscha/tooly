import { implementTool, withRun } from '../../contract.ts';
import { emojiSpec as spec, searchModeSpec } from './schema.ts';

// Nothing to compute: the UI filters its own data. The mode exists so the tool has a page, a name and a place in the
// catalogue.
const search = withRun(searchModeSpec, () => ({}));

export const emojiTool = implementTool(spec, [search]);
