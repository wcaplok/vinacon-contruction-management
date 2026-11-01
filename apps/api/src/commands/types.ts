import type { CommandCode, CommandParsed, CommandResult } from '@vinacon/shared';
import type { RequestCtx } from '../authz/context';

type CommandInput<C extends CommandCode> = C extends 'PHOTO_UPLOAD'
  ? CommandParsed<C> & { file: File; requestId?: number; deviceTime?: string }
  : CommandParsed<C>;

export type CommandHandler<C extends CommandCode> = (
  ctx: RequestCtx | null,
  input: CommandInput<C>,
) => Promise<CommandResult | unknown>;

export type CommandHandlerTable = { [C in CommandCode]?: CommandHandler<C> };
