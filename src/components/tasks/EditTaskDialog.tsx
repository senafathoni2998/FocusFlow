"use client"

import Modal from "@/components/ui/Modal"
import type { Task } from "@/types/task"
import EditTaskForm from "./EditTaskForm"

interface EditTaskDialogProps {
  task: Task
  subtasks?: Task[]
  onClose: () => void
  onUpdate?: () => void
}

/** The form of a task, in front of the page. */
export default function EditTaskDialog({ task, subtasks, onClose, onUpdate }: EditTaskDialogProps) {
  return (
    <Modal label="Edit task" onClose={onClose} className="max-w-md p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold text-gray-900">Edit Task</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-gray-400 hover:text-gray-600"
        >
          ✕
        </button>
      </div>
      <EditTaskForm task={task} subtasks={subtasks} onClose={onClose} onUpdate={onUpdate} />
    </Modal>
  )
}
