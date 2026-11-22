import * as fs from 'fs';
import * as path from 'path';

/**
 * The search paths of the werckmeister compiler, see SheetCompilerProgram::prepareSearchPaths
 * in werckmeister/src/SheetCompilerProgram.cpp. No vscode dependency, so it can be tested easily.
 */

export interface Environment {
    platform: NodeJS.Platform;
    env: { [key: string]: string | undefined };
    exists: (file: string) => boolean;
    /** resolves symlinks, sheetc does it too (/proc/self/exe) */
    realpath: (file: string) => string;
}

export const nodeEnvironment: Environment = {
    platform: process.platform,
    env: process.env,
    exists: file => fs.existsSync(file),
    realpath: file => fs.realpathSync(file),
};

export function sheetcExecutableName(platform: NodeJS.Platform): string {
    return platform === 'win32' ? 'sheetc.exe' : 'sheetc';
}

/**
 * The directory of the sheetc executable: the configured binary directory or the first
 * directory of PATH containing sheetc (like `which` / `where`). Symlinks are resolved.
 */
export function findSheetcDirectory(configuredBinaryDirectory: string | undefined, environment: Environment = nodeEnvironment): string | undefined {
    const pathModule = environment.platform === 'win32' ? path.win32 : path.posix;
    const executable = sheetcExecutableName(environment.platform);
    const directories = configuredBinaryDirectory
        ? [configuredBinaryDirectory]
        : (environment.env.PATH || environment.env.Path || '').split(pathModule.delimiter).filter(x => !!x);
    for (const directory of directories) {
        const file = pathModule.join(directory, executable);
        if (environment.exists(file)) {
            return pathModule.dirname(environment.realpath(file));
        }
    }
    return undefined;
}

/** the search paths sheetc uses to find resources like chords/default.chords */
export function werckmeisterSearchPaths(sheetcDirectory: string | undefined, environment: Environment = nodeEnvironment): string[] {
    const pathModule = environment.platform === 'win32' ? path.win32 : path.posix;
    const result: string[] = [];
    if (sheetcDirectory) {
        result.push(sheetcDirectory);
        result.push(pathModule.resolve(sheetcDirectory, '..', 'share', 'werckmeister'));
    }
    if (environment.platform !== 'win32') {
        result.push('/usr/local/share/werckmeister');
    }
    if (environment.env.WM_SOUNDFONT_PATH) {
        result.push(environment.env.WM_SOUNDFONT_PATH);
    }
    if (environment.env.WM_SEARCH_PATH) {
        result.push(...environment.env.WM_SEARCH_PATH.split(';').filter(x => !!x));
    }
    return result;
}

/** chords/default.chords in the first search path containing it */
export function findDefaultChordsFile(configuredBinaryDirectory: string | undefined, environment: Environment = nodeEnvironment): string | undefined {
    const pathModule = environment.platform === 'win32' ? path.win32 : path.posix;
    const sheetcDirectory = findSheetcDirectory(configuredBinaryDirectory, environment);
    return werckmeisterSearchPaths(sheetcDirectory, environment)
        .map(x => pathModule.join(x, 'chords', 'default.chords'))
        .find(x => environment.exists(x));
}
