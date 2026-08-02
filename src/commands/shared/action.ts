import type { Command } from "commander";
import * as out from "@/lib/output.js";

type CommandAction<TArgs extends unknown[]> = (...args: TArgs) => Promise<void> | void;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function commandAction<TArgs extends unknown[]>(action: CommandAction<TArgs>): CommandAction<TArgs> {
  return async (...args: TArgs) => {
    try {
      await action(...args);
    } catch (err) {
      out.error(errorMessage(err));
      process.exit(1);
    }
  };
}

export function addCommandAction<TArgs extends unknown[]>(
  command: Command,
  action: CommandAction<TArgs>
): Command {
  return command.action(commandAction(action));
}
