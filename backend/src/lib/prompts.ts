/** Reflection prompts. Kept in step with the list in CreatePostPage. */
export const PROMPTS = [
  'What made you smile today?',
  'What surprised you?',
  'What are you grateful for?',
  'What did you notice for the first time?',
  'Who made your day better?',
  'What small moment do you want to remember?',
];

export const pickPrompt = (rand: () => number = Math.random) =>
  PROMPTS[Math.floor(rand() * PROMPTS.length) % PROMPTS.length];
