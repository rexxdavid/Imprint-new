export function resolveDatabaseConfig(env?: Record<string, string | undefined>): {
  runtimeUrl: string;
  migrationUrl: string;
};
