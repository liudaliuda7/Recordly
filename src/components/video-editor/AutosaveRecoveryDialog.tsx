import { Clock, Trash, FileText } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/contexts/I18nContext";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";

export interface AutosaveFileInfo {
	path: string;
	name: string;
	updatedAt: number;
	originalProjectName?: string;
	videoPath?: string;
}

interface AutosaveRecoveryDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	autosaveFiles: AutosaveFileInfo[];
	onRestore: (filePath: string) => void;
	onIgnore: () => void;
	onDelete: (filePath: string) => void;
}

function formatDateTime(timestamp: number): string {
	const date = new Date(timestamp);
	return date.toLocaleString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function formatRelativeTime(timestamp: number): string {
	const now = Date.now();
	const diff = now - timestamp;

	const minutes = Math.floor(diff / 60000);
	const hours = Math.floor(diff / 3600000);
	const days = Math.floor(diff / 86400000);

	if (minutes < 1) return "Just now";
	if (minutes < 60) return `${minutes} min ago`;
	if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
	return `${days} day${days > 1 ? "s" : ""} ago`;
}

export default function AutosaveRecoveryDialog({
	open,
	onOpenChange,
	autosaveFiles,
	onRestore,
	onIgnore,
	onDelete,
}: AutosaveRecoveryDialogProps) {
	const { t } = useI18n();
	const [selectedFile, setSelectedFile] = useState<string | null>(null);

	useEffect(() => {
		if (open && autosaveFiles.length > 0) {
			setSelectedFile(autosaveFiles[0].path);
		} else {
			setSelectedFile(null);
		}
	}, [open, autosaveFiles]);

	const handleRestore = useCallback(() => {
		if (selectedFile) {
			onRestore(selectedFile);
			onOpenChange(false);
		}
	}, [selectedFile, onRestore, onOpenChange]);

	const handleIgnore = useCallback(() => {
		onIgnore();
		onOpenChange(false);
	}, [onIgnore, onOpenChange]);

	const handleDelete = useCallback(
		(filePath: string) => {
			onDelete(filePath);
			if (selectedFile === filePath) {
				setSelectedFile(null);
			}
		},
		[onDelete, selectedFile],
	);

	if (!open || autosaveFiles.length === 0) {
		return null;
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[500px]">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Clock className="h-5 w-5 text-amber-500" />
						{t("autosave.recoveryTitle", "Recover Unsaved Work")}
					</DialogTitle>
					<DialogDescription>
						{t(
							"autosave.recoveryDescription",
							"We found autosaved versions of your work from an unexpected shutdown.",
						)}
					</DialogDescription>
				</DialogHeader>

				<div className="max-h-[300px] overflow-y-auto space-y-2">
					{autosaveFiles.map((file) => (
						<div
							key={file.path}
							onClick={() => setSelectedFile(file.path)}
							className={`flex items-center gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
								selectedFile === file.path
									? "border-primary bg-primary/5"
									: "border-border hover:border-primary/50 hover:bg-accent/50"
							}`}
						>
							<div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10">
								<FileText className="h-5 w-5 text-primary" />
							</div>
							<div className="flex-1 min-w-0">
								<div className="font-medium text-sm truncate">
									{file.originalProjectName ||
										file.name.replace(/-\d+$/, "") ||
										t("autosave.untitled", "Untitled")}
								</div>
								<div className="flex items-center gap-2 text-xs text-muted-foreground">
									<span>{formatRelativeTime(file.updatedAt)}</span>
									<span>•</span>
									<span className="truncate">{formatDateTime(file.updatedAt)}</span>
								</div>
							</div>
							<Button
								variant="ghost"
								size="sm"
								className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
								onClick={(e) => {
									e.stopPropagation();
									handleDelete(file.path);
								}}
							>
								<Trash className="h-4 w-4" />
								<span className="sr-only">Delete</span>
							</Button>
						</div>
					))}
				</div>

				<DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-between sm:space-x-2">
					<Button variant="ghost" onClick={handleIgnore}>
						{t("autosave.ignoreAll", "Ignore All")}
					</Button>
					<div className="flex gap-2">
						<Button variant="secondary" onClick={handleIgnore}>
							{t("autosave.later", "Later")}
						</Button>
						<Button onClick={handleRestore} disabled={!selectedFile}>
							{t("autosave.restore", "Restore")}
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
