import { constants as fsConstants } from "node:fs";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { app } from "electron";
import { RECORDINGS_DIR, USER_DATA_PATH } from "../../appPaths";
import {
	PROJECT_FILE_EXTENSION,
	LEGACY_PROJECT_FILE_EXTENSIONS,
	PROJECTS_DIRECTORY_NAME,
	PROJECT_THUMBNAIL_SUFFIX,
	RECENT_PROJECTS_FILE,
	MAX_RECENT_PROJECTS,
	RECORDINGS_SETTINGS_FILE,
	AUTOSAVE_DIRECTORY_NAME,
	AUTOSAVE_FILE_EXTENSION,
	MAX_AUTOSAVE_FILES,
} from "../constants";
import type { ProjectLibraryEntry, RecordingSessionData } from "../types";
import {
	currentProjectPath,
	setCurrentProjectPath,
	setCurrentVideoPath,
	setCurrentRecordingSession,
	approvedLocalReadPaths,
	setCustomRecordingsDir,
	setRecordingsDirLoaded,
} from "../state";
import {
	normalizePath,
	normalizeVideoSourcePath,
	getRecordingsDir,
} from "../utils";


export { normalizePath, normalizeVideoSourcePath };

export function getAssetRootPath() {
	if (app.isPackaged) {
		return path.join(process.resourcesPath, "assets");
	}

	return path.join(app.getAppPath(), "public");
}

export function isPathInsideDirectory(candidatePath: string, directoryPath: string) {
	const normalizedCandidatePath = normalizePath(candidatePath);
	const normalizedDirectoryPath = normalizePath(directoryPath);
	return (
		normalizedCandidatePath === normalizedDirectoryPath ||
		normalizedCandidatePath.startsWith(`${normalizedDirectoryPath}${path.sep}`)
	);
}

export function isAllowedLocalReadPath(candidatePath: string) {
	const allowedPrefixes = [RECORDINGS_DIR, USER_DATA_PATH, getAssetRootPath(), app.getPath("temp")];
	const normalizedCandidatePath = normalizePath(candidatePath);

	return (
		existsSync(normalizedCandidatePath) ||
		allowedPrefixes.some((prefix) => isPathInsideDirectory(normalizedCandidatePath, prefix)) ||
		approvedLocalReadPaths.has(normalizedCandidatePath)
	);
}

export async function rememberApprovedLocalReadPath(filePath?: string | null) {
	const normalizedPath = normalizeVideoSourcePath(filePath);
	if (!normalizedPath) {
		return;
	}

	const resolvedPath = normalizePath(normalizedPath);
	approvedLocalReadPaths.add(resolvedPath);

	try {
		approvedLocalReadPaths.add(await fs.realpath(resolvedPath));
	} catch {
		// Ignore missing files; the eventual read will surface the real error.
	}
}

export async function replaceApprovedSessionLocalReadPaths(filePaths: Array<string | null | undefined>) {
	approvedLocalReadPaths.clear();
	await Promise.all(filePaths.map((filePath) => rememberApprovedLocalReadPath(filePath)));
}

export async function resolveProjectMediaSources(project: unknown): Promise<
	| { success: true; videoPath: string; webcamPath: string | null }
	| { success: false; message: string }
> {
	if (!project || typeof project !== "object") {
		return { success: false, message: "Invalid project file format" };
	}

	const rawVideoPath = (project as { videoPath?: unknown }).videoPath;
	if (typeof rawVideoPath !== "string") {
		return { success: false, message: "Project file is missing a video path" };
	}

	const normalizedVideoPath = normalizeVideoSourcePath(rawVideoPath);
	if (!normalizedVideoPath) {
		return { success: false, message: "Project file is missing a valid video path" };
	}

	try {
		await fs.access(normalizedVideoPath, fsConstants.F_OK);
	} catch {
		return {
			success: false,
			message: `Project video file not found: ${normalizedVideoPath}`,
		};
	}

	const rawWebcamPath =
		typeof (project as { editor?: { webcam?: { sourcePath?: unknown } } }).editor?.webcam
			?.sourcePath === "string"
			? ((project as { editor?: { webcam?: { sourcePath?: string } } }).editor?.webcam
					?.sourcePath ?? null)
			: null;
	const normalizedWebcamPath = normalizeVideoSourcePath(rawWebcamPath);

	if (!normalizedWebcamPath) {
		return {
			success: true,
			videoPath: normalizedVideoPath,
			webcamPath: null,
		};
	}

	try {
		await fs.access(normalizedWebcamPath, fsConstants.F_OK);
		return {
			success: true,
			videoPath: normalizedVideoPath,
			webcamPath: normalizedWebcamPath,
		};
	} catch {
		return {
			success: true,
			videoPath: normalizedVideoPath,
			webcamPath: null,
		};
	}
}

export async function getProjectsDir() {
	const projectsDir = path.join(await getRecordingsDir(), PROJECTS_DIRECTORY_NAME);
	await fs.mkdir(projectsDir, { recursive: true });
	return projectsDir;
}

export async function persistRecordingsDirectorySetting(nextDir: string) {
	setCustomRecordingsDir(path.resolve(nextDir));
	setRecordingsDirLoaded(true);
	await fs.writeFile(
		RECORDINGS_SETTINGS_FILE,
		JSON.stringify({ recordingsDir: path.resolve(nextDir) }, null, 2),
		"utf-8",
	);
}

export function hasProjectFileExtension(filePath: string) {
	const extension = path.extname(filePath).replace(/^\./, "").toLowerCase();
	return [PROJECT_FILE_EXTENSION, ...LEGACY_PROJECT_FILE_EXTENSIONS].includes(extension);
}

export function getProjectThumbnailPath(projectPath: string) {
	return `${projectPath}${PROJECT_THUMBNAIL_SUFFIX}`;
}

export async function saveProjectThumbnail(projectPath: string, thumbnailDataUrl?: string | null) {
	const thumbnailPath = getProjectThumbnailPath(projectPath);
	if (!thumbnailDataUrl) {
		await fs.rm(thumbnailPath, { force: true }).catch(() => undefined);
		return null;
	}

	const match = thumbnailDataUrl.match(/^data:image\/png;base64,(.+)$/);
	if (!match) {
		throw new Error("Project thumbnail must be a PNG data URL.");
	}

	await fs.writeFile(thumbnailPath, Buffer.from(match[1], "base64"));
	return thumbnailPath;
}

export async function loadRecentProjectPaths() {
	try {
		const content = await fs.readFile(RECENT_PROJECTS_FILE, "utf-8");
		const parsed = JSON.parse(content) as { paths?: unknown };
		return Array.isArray(parsed.paths)
			? parsed.paths.filter(
					(value): value is string =>
						typeof value === "string" && value.trim().length > 0,
				)
			: [];
	} catch {
		return [];
	}
}

export async function saveRecentProjectPaths(paths: string[]) {
	const normalizedPaths = Array.from(new Set(paths.map((value) => normalizePath(value)))).slice(
		0,
		MAX_RECENT_PROJECTS,
	);
	await fs.writeFile(
		RECENT_PROJECTS_FILE,
		JSON.stringify({ paths: normalizedPaths }, null, 2),
		"utf-8",
	);
}

export async function rememberRecentProject(projectPath: string) {
	if (!hasProjectFileExtension(projectPath)) {
		return;
	}

	const existingPaths = await loadRecentProjectPaths();
	await saveRecentProjectPaths([projectPath, ...existingPaths]);
}

export async function buildProjectLibraryEntry(
	projectPath: string,
	projectsDir: string,
): Promise<ProjectLibraryEntry | null> {
	try {
		const normalizedPath = normalizePath(projectPath);
		if (!hasProjectFileExtension(normalizedPath)) {
			return null;
		}

		const stats = await fs.stat(normalizedPath);
		if (!stats.isFile()) {
			return null;
		}

		const thumbnailPath = getProjectThumbnailPath(normalizedPath);
		const thumbnailExists = await fs
			.access(thumbnailPath, fsConstants.R_OK)
			.then(() => true)
			.catch(() => false);

		return {
			path: normalizedPath,
			name: path.basename(normalizedPath).replace(
			new RegExp(`\\.(${[PROJECT_FILE_EXTENSION, ...LEGACY_PROJECT_FILE_EXTENSIONS].join("|")})$`, "i"),
			"",
		),
			updatedAt: stats.mtimeMs,
			thumbnailPath: thumbnailExists ? thumbnailPath : null,
			isCurrent: Boolean(
				currentProjectPath && normalizePath(currentProjectPath) === normalizedPath,
			),
			isInProjectsDirectory: path.dirname(normalizedPath) === normalizePath(projectsDir),
		};
	} catch {
		return null;
	}
}

export async function listProjectLibraryEntries() {
	const projectsDir = await getProjectsDir();
	const projectPaths: string[] = [];

	try {
		const entries = await fs.readdir(projectsDir, { withFileTypes: true });
		for (const entry of entries) {
			if (!entry.isFile()) {
				continue;
			}

			const entryPath = path.join(projectsDir, entry.name);
			if (hasProjectFileExtension(entryPath)) {
				projectPaths.push(entryPath);
			}
		}
	} catch {
		// Ignore directory read failures and fall back to recent files.
	}

	const recentProjectPaths = await loadRecentProjectPaths();
	const candidatePaths = Array.from(new Set([...projectPaths, ...recentProjectPaths]));
	const entries = (
		await Promise.all(
			candidatePaths.map((candidatePath) =>
				buildProjectLibraryEntry(candidatePath, projectsDir),
			),
		)
	)
		.filter((entry): entry is ProjectLibraryEntry => entry != null)
		.sort((left, right) => right.updatedAt - left.updatedAt);

	await saveRecentProjectPaths(entries.map((entry) => entry.path));

	return {
		projectsDir,
		entries,
	};
}

export async function loadProjectFromPath(projectPath: string) {
	const normalizedPath = normalizePath(projectPath);
	let project: unknown;
	try {
		const content = await fs.readFile(normalizedPath, "utf-8");
		project = JSON.parse(content);
	} catch (error) {
		return {
			success: false,
			canceled: false,
			message: `Failed to read project file: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
	const mediaSources = await resolveProjectMediaSources(project);

	if (!mediaSources.success) {
		return {
			success: false,
			canceled: false,
			message: mediaSources.message,
		};
	}
	const projectObj = project as Record<string, unknown>;
	const editorObj = projectObj?.editor as Record<string, unknown> | undefined;
	const audioTracks = editorObj?.audioTracks as { sourcePath?: unknown }[] | undefined;
	const approvedProjectPaths: Array<string | null | undefined> = [
		mediaSources.videoPath,
		mediaSources.webcamPath,
	];
	if (Array.isArray(audioTracks)) {
		for (const track of audioTracks) {
			if (typeof track?.sourcePath === "string") {
				approvedProjectPaths.push(track.sourcePath);
			}
		}
	}
	await replaceApprovedSessionLocalReadPaths(approvedProjectPaths);
	await rememberRecentProject(normalizedPath);

	setCurrentProjectPath(normalizedPath);
	setCurrentVideoPath(mediaSources.videoPath);
	setCurrentRecordingSession({
		videoPath: mediaSources.videoPath,
		webcamPath: mediaSources.webcamPath,
		timeOffsetMs: 0,
	} as RecordingSessionData);

	return {
		success: true,
		path: normalizedPath,
		project,
	};
}

export function isTrustedProjectPath(filePath?: string | null): boolean {
	if (!filePath || !currentProjectPath) return false;
	return normalizePath(filePath) === normalizePath(currentProjectPath);
}

export function getAutosaveDir(): string {
	return path.join(USER_DATA_PATH, AUTOSAVE_DIRECTORY_NAME);
}

function hasAutosaveFileExtension(fileName: string): boolean {
	return fileName.endsWith(`.${AUTOSAVE_FILE_EXTENSION}`);
}

export interface AutosaveFileInfo {
	path: string;
	name: string;
	updatedAt: number;
	originalProjectName?: string;
	videoPath?: string;
}

export async function listAutosaveFiles(): Promise<AutosaveFileInfo[]> {
	const autosaveDir = getAutosaveDir();
	const files: AutosaveFileInfo[] = [];

	try {
		const dirExists = existsSync(autosaveDir);
		if (!dirExists) {
			return files;
		}

		const entries = await fs.readdir(autosaveDir, { withFileTypes: true });

		for (const entry of entries) {
			if (entry.isFile() && hasAutosaveFileExtension(entry.name)) {
				const filePath = path.join(autosaveDir, entry.name);
				try {
					const stats = await fs.stat(filePath);

					let originalProjectName: string | undefined;
					let videoPath: string | undefined;

					try {
						const content = await fs.readFile(filePath, "utf-8");
						const data = JSON.parse(content) as Record<string, unknown>;

						if (typeof data.originalProjectName === "string") {
							originalProjectName = data.originalProjectName;
						} else if (typeof data.videoPath === "string") {
							originalProjectName = path.basename(
								data.videoPath,
								path.extname(data.videoPath),
							);
						}

						if (typeof data.videoPath === "string") {
							videoPath = data.videoPath;
						}
					} catch {
					}

					files.push({
						path: filePath,
						name: entry.name,
						updatedAt: stats.mtimeMs,
						originalProjectName,
						videoPath,
					});
				} catch {
					console.warn(`Failed to read autosave file: ${filePath}`);
				}
			}
		}

		files.sort((a, b) => b.updatedAt - a.updatedAt);
	} catch (error) {
		console.warn("Failed to list autosave files:", error);
	}

	return files;
}

export async function saveAutosaveFile(
	projectData: unknown,
	originalProjectPath?: string | null,
): Promise<{ success: boolean; path?: string; error?: string }> {
	try {
		const autosaveDir = getAutosaveDir();

		const dirExists = existsSync(autosaveDir);
		if (!dirExists) {
			await fs.mkdir(autosaveDir, { recursive: true });
		}

		const timestamp = Date.now();
		let originalProjectName: string | undefined;

		if (originalProjectPath) {
			originalProjectName = path.basename(
				originalProjectPath,
				`.${PROJECT_FILE_EXTENSION}`,
			);
		}

		const projectObj = projectData as Record<string, unknown>;
		const saveData = {
			...projectObj,
			autosaveTimestamp: timestamp,
			originalProjectPath: originalProjectPath || null,
			originalProjectName: originalProjectName || null,
		};

		const fileName = originalProjectName
			? `${originalProjectName}-${timestamp}.${AUTOSAVE_FILE_EXTENSION}`
			: `autosave-${timestamp}.${AUTOSAVE_FILE_EXTENSION}`;

		const filePath = path.join(autosaveDir, fileName);

		await fs.writeFile(filePath, JSON.stringify(saveData, null, 2), "utf-8");

		const existingFiles = await listAutosaveFiles();
		if (existingFiles.length > MAX_AUTOSAVE_FILES) {
			const filesToDelete = existingFiles.slice(MAX_AUTOSAVE_FILES);
			for (const file of filesToDelete) {
				try {
					await fs.unlink(file.path);
				} catch (error) {
					console.warn(`Failed to delete old autosave file: ${file.path}`, error);
				}
			}
		}

		return { success: true, path: filePath };
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : String(error);
		return { success: false, error: errorMessage };
	}
}

export async function loadAutosaveFile(filePath: string): Promise<{
	success: boolean;
	project?: unknown;
	error?: string;
}> {
	try {
		const normalizedPath = normalizePath(filePath);
		const autosaveDir = getAutosaveDir();

		if (!normalizedPath.startsWith(autosaveDir)) {
			return {
				success: false,
				error: "Invalid autosave file path - not in autosave directory",
			};
		}

		if (!hasAutosaveFileExtension(normalizedPath)) {
			return {
				success: false,
				error: "Invalid autosave file extension",
			};
		}

		const content = await fs.readFile(normalizedPath, "utf-8");
		const data = JSON.parse(content);

		return { success: true, project: data };
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : String(error);
		return { success: false, error: errorMessage };
	}
}

export async function deleteAutosaveFile(
	filePath: string,
): Promise<{ success: boolean; error?: string }> {
	try {
		const normalizedPath = normalizePath(filePath);
		const autosaveDir = getAutosaveDir();

		if (!normalizedPath.startsWith(autosaveDir)) {
			return {
				success: false,
				error: "Invalid autosave file path - not in autosave directory",
			};
		}

		await fs.unlink(normalizedPath);
		return { success: true };
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : String(error);
		return { success: false, error: errorMessage };
	}
}

export async function deleteAllAutosaveFiles(): Promise<{
	success: boolean;
	error?: string;
}> {
	try {
		const files = await listAutosaveFiles();

		for (const file of files) {
			try {
				await fs.unlink(file.path);
			} catch (error) {
				console.warn(`Failed to delete autosave file: ${file.path}`, error);
			}
		}

		return { success: true };
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : String(error);
		return { success: false, error: errorMessage };
	}
}

