/** Whether `.mdx` notes run the workspace owner's React components, read once when the server starts. */

export interface MdxComponentsDeployment {
  /** A local workspace, where the switch defaults to on. */
  local: boolean;
  /** Visitors choose their own repository (`choosesRepository()`). */
  visitorChoice: boolean;
  /** An edition composes the app (`editionSources` given, or no workspace choices). */
  edition: boolean;
}

/**
 * `MYGITNOTES_MDX_COMPONENTS` = `on` | `off`; unset or empty means on in a local workspace and off on a remote
 * deployment. Any other value, or `on` where readers bring their own repositories, stops the server at start.
 * Nothing in a repository is read: the deployment alone decides.
 */
export function mdxComponentsSetting(env: NodeJS.ProcessEnv, deployment: MdxComponentsDeployment): boolean {
  const value = env.MYGITNOTES_MDX_COMPONENTS;
  if (value && value !== 'on' && value !== 'off') throw new Error(`MYGITNOTES_MDX_COMPONENTS is "${value}"; it must be on or off.`);
  const on = value ? value === 'on' : deployment.local;
  if (on && (deployment.visitorChoice || deployment.edition)) {
    throw new Error("MDX components run the workspace owner's code in every reader's browser; a deployment whose readers bring their own repositories cannot turn them on. Remove MYGITNOTES_MDX_COMPONENTS=on.");
  }
  return on;
}
