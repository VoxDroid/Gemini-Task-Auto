import { PopupController, createBrowserPopupDeps } from './popup-controller';

const controller = new PopupController(createBrowserPopupDeps());
void controller.init();
