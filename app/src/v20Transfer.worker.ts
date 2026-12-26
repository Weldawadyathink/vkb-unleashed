import { importNgLibrary } from './core/v20Library';
import { createNgLibraryZip, readNgLibraryZip, reviewNgFiles, type NgPortable } from './core/v20Transfer';
import { setupTransfer } from './core/transferWorker';

setupTransfer<NgPortable>({
  open: readNgLibraryZip, create: createNgLibraryZip, save: importNgLibrary, check: reviewNgFiles,
});
