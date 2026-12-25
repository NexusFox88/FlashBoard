import "./style.css";
export const metadata = { title: "Sales by market · FlashBoard" };
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
