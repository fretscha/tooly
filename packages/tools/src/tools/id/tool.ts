import { generateIds, inspectId } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, idSpec, inspectModeSpec } from './schema.ts';

export const idTool = implementTool(idSpec, [
  withRun(generateModeSpec, ({ kind, count, namespace, name }, deps) => ({
    ids: generateIds(
      {
        kind,
        count,
        ...(namespace === undefined ? {} : { namespace }),
        ...(name === undefined ? {} : { name }),
      },
      deps,
    ),
  })),
  withRun(inspectModeSpec, ({ id }) => inspectId(id)),
]);
