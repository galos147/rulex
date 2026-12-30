import { browser } from 'wxt/browser';

export async function openPanelOnToolbarClick(): Promise<void> {
  try {
    await browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.error('[RULEX] Could not link the toolbar icon to the side panel.', error);
  }
}
