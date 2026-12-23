import styles from "./queue-panel.module.css";

/**
 * What the Queue shows while it is empty, in the desktop column and in the phone's Queue sheet alike.
 * The songs played lately (#195) and most (#196) in this server go here.
 */
export function EmptyQueue() {
  return <p className={styles.empty}>คิวว่าง</p>;
}
