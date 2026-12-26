import { reviewLibraryFiles } from './core/libraryFiles';
import { importLibrary } from './core/library';
import { createLibraryZip, readLibraryZip, type LibraryItem } from './core/libraryTransfer';
import { setupTransfer } from './core/transferWorker';

setupTransfer<LibraryItem>({ open: readLibraryZip, check: reviewLibraryFiles, create: createLibraryZip, save: importLibrary });
