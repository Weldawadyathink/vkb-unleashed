import { Component, type ReactNode } from 'react';
import { Notice } from './shared';

// A browser may still have a session open after a new deployment removed its chunks.
// Keep the draft, history, and profile export available if a single tool fails to load.
export class ToolBoundary extends Component<{ children: ReactNode; close?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.close) return <Notice kind="warn">This tool couldn’t open. Check the connection and reload to get the latest version.
      <button className="link" onClick={this.props.close}>Return home</button></Notice>;
    return <Notice kind="warn">This tool couldn’t open. Your settings are still in the workspace. Save your profile before reloading the application.</Notice>;
  }
}
