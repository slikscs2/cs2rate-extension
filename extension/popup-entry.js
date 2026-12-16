import { setupPanel } from './popup.js';
import { initializePreferences } from './preferences.js';

await initializePreferences();
setupPanel(document);
