import { OptionsController, createBrowserOptionsDeps } from './options-controller';

const controller = new OptionsController(createBrowserOptionsDeps());
void controller.init();
