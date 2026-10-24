import type { CommandCode, CommandParsed, CommandResult } from '@vinacon/shared';
import type { RequestCtx } from '../authz/context';

export type CommandHandler<C extends CommandCode> = (
  ctx: RequestCtx | null,
  input: CommandParsed<C>,
) => Promise<CommandResult | unknown>;

export type CommandHandlerTable = { [C in CommandCode]?: CommandHandler<C> };
