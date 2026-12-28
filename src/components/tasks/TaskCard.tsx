"use client";

import { useState } from "react";
import { updateTask, deleteTask, completeTask } from "@/app/actions/tasks";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import EditTaskForm from "./EditTaskForm";
import Modal from "@/components/ui/Modal";
import type { Task } from "@/types/task";
import { answered } from "@/lib/answered";
import { subtaskProgress } from "@/lib/subtasks";
import { RECURRENCE_LABELS, type RecurrenceFreq } from "@/lib/recurrence";

interface TaskCardProps {
  task: Task;
  subtasks?: Task[];
  onUpdate?: () => void;
}

const priorityColors = {
  none: "bg-gray-100 text-gray-700 border-gray-200",
  low: "bg-success-100 text-success-800 border-success-200",
  medium: "bg-warning-100 text-warning-800 border-warning-200",
  high: "bg-danger-100 text-danger-800 border-danger-200",
};

const statusColors = {
  todo: "bg-gray-100 text-gray-800",
  "in-progress": "bg-primary-100 text-primary-800",
  completed: "bg-success-100 text-success-800",
  "wont-do": "bg-gray-200 text-gray-600 line-through",
};

export default function TaskCard({ task, subtasks, onUpdate }: TaskCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** The status just chosen, until the server has answered. */
  const [chosen, setChosen] = useState<string | null>(null);
  const { done, total } = subtaskProgress(subtasks);

  const handleStatusChange = async (newStatus: string) => {
    setChosen(newStatus);
    // Route completion through completeTask so recurring tasks roll forward.
    const res = await answered<{ error?: string }>(
      newStatus === "completed" ? completeTask(task.id) : updateTask(task.id, { status: newStatus }),
    );
    setChosen(null);
    if (res.error) alert(res.error);
    if (!("unreachable" in res)) onUpdate?.();
  };

  const handleDelete = async () => {
    if (!confirm("Are you sure you want to delete this task?")) return;

    // `deleting` was never cleared, and router.refresh() re-renders this same
    // instance (key = task.id), so any failure — a rejected call or a returned
    // {error} — left the button disabled and reading "Deleting..." until a full
    // page reload, with the error itself swallowed.
    setDeleting(true);
    try {
      const res = await deleteTask(task.id);
      if (res?.error) {
        alert(res.error);
        return;
      }
      onUpdate?.();
    } catch {
      alert("Failed to delete task. Please try again.");
    } finally {
      setDeleting(false);
    }
  };

  const formatDate = (date: Date | null) => {
    if (!date) return null;
    return new Date(date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  };

  return (
    <div
      className={`bg-white rounded-lg shadow-sm border p-4 hover:shadow-md transition ${task.status === "completed" ? "opacity-60" : ""}`}
    >
      <div className="flex items-start justify-between mb-2">
        <h3
          className={`font-semibold text-lg ${task.status === "completed" ? "line-through text-gray-500" : "text-gray-900"}`}
        >
          {task.title}
        </h3>
        <div className="flex gap-2">
          <select
            value={chosen ?? task.status}
            disabled={chosen !== null}
            onChange={(e) => handleStatusChange(e.target.value)}
            className={`text-xs px-2 py-1 rounded-full border ${statusColors[task.status as keyof typeof statusColors]} cursor-pointer`}
          >
            <option value="todo">To Do</option>
            <option value="in-progress">In Progress</option>
            <option value="completed">Completed</option>
            {/* "wont-do" is a valid status at the data layer, but not offered here
                until the Phase 2 workspace can show it in a filter/section — the
                3-column board has nowhere to display it. */}
          </select>
        </div>
      </div>

      {task.description && (
        <div className="text-gray-600 text-sm mb-4 prose prose-sm max-w-none">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              p: ({ children }) => <p className="mb-1 last:mb-0">{children}</p>,
              ul: ({ children }) => (
                <ul className="list-disc list-inside mb-1">{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal list-inside mb-1">{children}</ol>
              ),
              li: ({ children }) => <li className="mb-0">{children}</li>,
              strong: ({ children }) => (
                <strong className="font-semibold text-gray-900">
                  {children}
                </strong>
              ),
              em: ({ children }) => <em className="italic">{children}</em>,
              a: ({ href, children }) => (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary-600 hover:text-primary-700 underline"
                >
                  {children}
                </a>
              ),
              code: ({ children }) => (
                <code className="bg-gray-200 px-1 py-0.5 rounded text-xs font-mono">
                  {children}
                </code>
              ),
            }}
          >
            {task.description}
          </ReactMarkdown>
        </div>
      )}

      {task.tags && task.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {task.tags.map((tag) => (
            <span
              key={tag.id}
              className="text-xs px-2 py-0.5 rounded-full bg-primary-50 text-primary-700 border border-primary-100"
            >
              #{tag.name}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2">
          <span
            className={`text-xs px-2 py-1 rounded-full border ${priorityColors[task.priority as keyof typeof priorityColors]}`}
          >
            {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}{" "}
            Priority
          </span>
          {task.dueDate && (
            <span className="text-xs px-2 py-1 rounded-full bg-gray-100 text-gray-700">
              Due: {formatDate(task.dueDate)}
            </span>
          )}
          {total > 0 && (
            <span
              className={`text-xs px-2 py-1 rounded-full ${done === total ? "bg-success-100 text-success-800" : "bg-gray-100 text-gray-700"}`}
              title="Subtasks completed"
            >
              ☑ {done}/{total}
            </span>
          )}
          {task.recurrence && (
            <span className="text-xs px-2 py-1 rounded-full bg-primary-50 text-primary-700" title="Repeats">
              🔁 {RECURRENCE_LABELS[task.recurrence.freq as RecurrenceFreq] ?? "Repeats"}
            </span>
          )}
          {(task.timeEstimateMin != null || (task.actualMin ?? 0) > 0) && (
            <span
              className={`text-xs px-2 py-1 rounded-full tabular-nums ${
                task.timeEstimateMin != null && (task.actualMin ?? 0) > task.timeEstimateMin
                  ? "bg-warning-100 text-warning-800"
                  : "bg-success-100 text-success-800"
              }`}
              title="Time tracked vs estimate"
            >
              ⏱ {task.actualMin ?? 0}m
              {task.timeEstimateMin != null ? `/${task.timeEstimateMin}m` : ""}
            </span>
          )}
          {task.reminders && task.reminders.length > 0 && (
            <span
              className="text-xs px-2 py-1 rounded-full bg-warning-50 text-warning-700"
              title={`${task.reminders.length} reminder${task.reminders.length > 1 ? "s" : ""}`}
            >
              🔔 {task.reminders.length}
            </span>
          )}
        </div>

        <div className="ml-auto flex gap-3">
          <button
            onClick={() => setIsEditing(true)}
            className="text-primary-600 hover:text-primary-800 text-sm"
          >
            Edit
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="text-danger-600 hover:text-danger-800 text-sm disabled:opacity-50"
          >
            {deleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>

      {isEditing && (
        <Modal label="Edit task" onClose={() => setIsEditing(false)} className="max-w-md p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-gray-900">Edit Task</h2>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              aria-label="Close"
              className="text-gray-400 hover:text-gray-600"
            >
              ✕
            </button>
          </div>
          <EditTaskForm
            task={task}
            subtasks={subtasks}
            onClose={() => setIsEditing(false)}
            onUpdate={onUpdate}
          />
        </Modal>
      )}
    </div>
  );
}
