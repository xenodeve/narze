import { BotStatusCard } from "@/components/bot-status-card";
import { SignedInArea } from "@/components/signed-in-area";
import styles from "./home.module.css";

/** Home: its own page, and what a phone's player lies over on a server's page (#188). */
export function Home() {
  return (
    <div className={styles.main}>
      <header className={styles.head}>
        <h1 className={styles.title}>เพลงของห้อง คุมได้จากทุกแท็บ</h1>
        <p className={styles.lede}>เล่น ค้นหา และจัดคิวเพลงใน Discord จากเบราว์เซอร์ ทุกการเปลี่ยนแปลงซิงก์ถึงทุกคนในไม่กี่อึดใจ</p>
      </header>
      <div>
        <BotStatusCard />
        <SignedInArea />
      </div>
    </div>
  );
}
