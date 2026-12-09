export const metadata = {
  title: 'Shiv Patel | Freelance Web & Software Developer',
  description: 'Work with Shiv Patel to build responsive websites, web applications, and custom software for your business. Explore projects and discuss your next idea.'
};
export default function RootLayout({ children }) {
  return <html lang="en" suppressHydrationWarning><body style={{ margin: 0 }}>{children}</body></html>;
}
