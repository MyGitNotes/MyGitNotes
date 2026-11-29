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
 * `MYGITNOTES_MDX_COMPONENTS` = `on` | `off`; unset or empty means on in a local workspace that no edition composes and whose
 * visitors do not choose their repository, and off everywhere else. Any other value, or an explicit `on` where readers bring their
 * own repositories, stops the server at start.
 * Nothing in a repository is read: the deployment alone decides.
 */
export function mdxComponentsSetting(env: NodeJS.ProcessEnv, deployment: MdxComponentsDeployment): boolean {
  const value = env.MYGITNOTES_MDX_COMPONENTS;
  if (value && value !== 'on' && value !== 'off') throw new Error(`MYGITNOTES_MDX_COMPONENTS is "${value}"; it must be on or off.`);
  const shared = deployment.visitorChoice || deployment.edition;
  if (!value) return deployment.local && !shared;
  const on = value === 'on';
  if (on && shared) {
    throw new Error("MDX components run the workspace owner's code in every reader's browser; a deployment whose readers bring their own repositories cannot turn them on. Remove MYGITNOTES_MDX_COMPONENTS=on.");
  }
  return on;
}
