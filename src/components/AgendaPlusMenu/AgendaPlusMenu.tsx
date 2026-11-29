import { AnimatePresence, motion } from "motion/react";
import { Calendar, CheckCircle } from "lucide-react";
import "./AgendaPlusMenu.css";

type AgendaPlusMenuProps = {
  open: boolean;
  onClose: () => void;
  onNewAppointment: () => void;
  onNewTask: () => void;
};

export function AgendaPlusMenu({
  open,
  onClose,
  onNewAppointment,
  onNewTask,
}: AgendaPlusMenuProps) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            type="button"
            className="agenda-plus-menu__veil"
            aria-label="Fermer le menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            className="agenda-plus-menu"
            role="menu"
            initial={{ opacity: 0, scale: 0.92, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -4 }}
            transition={{ type: "spring", stiffness: 520, damping: 34 }}
          >
            <button
              type="button"
              role="menuitem"
              className="agenda-plus-menu__btn"
              onClick={() => {
                onClose();
                onNewAppointment();
              }}
            >
              <span
                className="agenda-plus-menu__icon agenda-plus-menu__icon--calendar"
                aria-hidden
              >
                <Calendar size={16} strokeWidth={2.2} />
              </span>
              Nouveau rendez-vous
            </button>
            <button
              type="button"
              role="menuitem"
              className="agenda-plus-menu__btn"
              onClick={() => {
                onClose();
                onNewTask();
              }}
            >
              <span
                className="agenda-plus-menu__icon agenda-plus-menu__icon--task"
                aria-hidden
              >
                <CheckCircle size={16} strokeWidth={2.2} />
              </span>
              Nouvelle tâche
            </button>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}