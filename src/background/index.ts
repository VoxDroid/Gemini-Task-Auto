import { getExtensionApi } from '../shared/browser-api';
import { BackgroundController } from './controller';

const controller = new BackgroundController(getExtensionApi());
controller.init();
