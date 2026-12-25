import { knownTokenisedSecurity, type AssetSymbol, type TokenisedSecurity } from './model/index.js';
import type { EngineSettings } from './types.js';

/** The user's answer for this coin (`EngineSettings.securityTokens`), if there is one. */
export function securityAnswer(asset: AssetSymbol, settings: Pick<EngineSettings, 'securityTokens'>): boolean | undefined {
  const answers = settings.securityTokens;
  return answers && Object.hasOwn(answers, asset) ? answers[asset] : undefined;
}

/**
 * Is this coin a security in token form? The user's answer, else the list of known ones. Whether that changes the tax is
 * the jurisdiction's business.
 */
export function isSecurityToken(asset: AssetSymbol, settings: Pick<EngineSettings, 'securityTokens'>): boolean {
  return securityAnswer(asset, settings) ?? knownTokenisedSecurity(asset) !== undefined;
}

/** A known security token the user has not answered for: the engine asks (issue "security-token"). */
export function unansweredSecurity(asset: AssetSymbol, settings: Pick<EngineSettings, 'securityTokens'>): TokenisedSecurity | undefined {
  return securityAnswer(asset, settings) === undefined ? knownTokenisedSecurity(asset) : undefined;
}
