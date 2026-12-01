import type {
  StoryTemplateFile as StoryTemplateFileEntry,
  StoryTemplateProject as StoryTemplateFileRecord,
} from './storyTemplate.js';

export type { StoryTemplateFileEntry, StoryTemplateFileRecord };

/**
 * Host-owned discovery hook for the Monogatari story template.
 *
 * `workspaceTemplate.ts` owns `createWorkspaceTemplate` and must stay free of
 * module cycles, so the story template registers a builder here and the
 * workspace template delegates to it when the project's starter is
 * `noobi-monogatari-story`. The registry is a single slot on purpose: there is
 * exactly one host story template, and an accidental double registration is a
 * programming error rather than a supported extension point.
 */
let registeredBuilder: ((project: StoryTemplateFileRecord) => StoryTemplateFileEntry[]) | null = null;

/** Registers the story-template file builder. Throws on double registration. */
export function registerStoryTemplateBuilder(
  builder: (project: StoryTemplateFileRecord) => StoryTemplateFileEntry[],
): void {
  if (registeredBuilder) {
    throw new Error('A story template builder is already registered');
  }
  registeredBuilder = builder;
}

/** Returns whether the story template builder has been registered. */
export function hasStoryTemplateBuilder(): boolean {
  return registeredBuilder !== null;
}

/** Removes the registered builder. Test-only. */
export function resetStoryTemplateBuilder(): void {
  registeredBuilder = null;
}

/**
 * Builds every file for a story-template workspace.
 *
 * Returns `null` when no builder is registered so the caller can fall back to
 * the neutral browser starter instead of failing project creation.
 */
export function buildStoryTemplateFiles(
  project: StoryTemplateFileRecord,
): StoryTemplateFileEntry[] | null {
  if (!registeredBuilder) return null;
  return registeredBuilder(project);
}
