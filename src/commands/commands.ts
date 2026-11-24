export interface Command {
  id: string;
  title: string;
  run: () => void | Promise<void>;
}

export class CommandRegistry {
  private readonly commands = new Map<string, Command>();

  register(command: Command): void {
    if (this.commands.has(command.id)) throw new Error(`Command registered twice: ${command.id}`);
    this.commands.set(command.id, command);
  }

  run(id: string): void {
    const command = this.commands.get(id);
    if (!command) throw new Error(`Unknown command: ${id}`);
    void Promise.resolve(command.run()).catch((err: unknown) => console.error(`Command ${id} failed`, err));
  }

  all(): Command[] {
    return [...this.commands.values()];
  }
}
