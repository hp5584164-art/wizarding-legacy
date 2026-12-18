import './styles/portal.css';
import { WorldEngine } from './engine/worldEngine';
import { UIController } from './ui/uiController';

async function bootstrapWizardingLegacy(): Promise<void> {
  const rootElement = document.getElementById('app');
  if (!rootElement) {
    return;
  }

  const worldEngine = new WorldEngine();
  await worldEngine.initialize();

  const ui = new UIController(rootElement, worldEngine);
  ui.mount();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void bootstrapWizardingLegacy();
  });
} else {
  void bootstrapWizardingLegacy();
}
