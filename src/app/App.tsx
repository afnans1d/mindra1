import React from 'react';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { AuthProvider } from '../contexts/AuthContext';
import { LocaleProvider } from '../contexts/LocaleContext';
import { MindraDataProvider } from '../contexts/MindraDataContext';
import { ThemeProvider } from '../contexts/ThemeContext';
import { MindraRoutes } from './routes';

export function App() {
  return (
    <ErrorBoundary>
      <LocaleProvider>
        <ThemeProvider>
          <AuthProvider>
            <MindraDataProvider>
              <MindraRoutes />
            </MindraDataProvider>
          </AuthProvider>
        </ThemeProvider>
      </LocaleProvider>
    </ErrorBoundary>
  );
}

export default App;
