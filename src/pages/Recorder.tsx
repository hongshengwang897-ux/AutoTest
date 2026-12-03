import { useNavigate } from "react-router-dom";
import { useRecorderController } from "./recorder/useRecorderController";
import { RecorderHeader } from "./recorder/RecorderHeader";
import { RecorderUrlBar } from "./recorder/RecorderUrlBar";
import { EmbeddedViewport } from "./recorder/EmbeddedViewport";
import { StepsList } from "./recorder/StepsList";
import { ScriptPreview } from "./recorder/ScriptPreview";
import { PageUrlsList } from "./recorder/PageUrlsList";
import { SaveCaseDialog } from "./recorder/SaveCaseDialog";

// ---- 主组件（默认导出，行为与拆分前一致；逻辑集中在 useRecorderController）----
export default function Recorder() {
  const navigate = useNavigate();
  const {
    url, setUrl, sessionId, phase, snapshot, selectedElement, selectedAction, selectedValue,
    setSelectedElement, setSelectedAction, setSelectedValue,
    inspecting, performing, cancellingVisit, copied, error,
    session, saveCase, generatedScript, uniquePages,
    savingElements, elementNotice, authNotice, autoSavedInfo,
    handleSaveElements, handleViewportClick, handleEmbeddedAction,
    handleVisit, handleCancelVisit, handleStartRecording, handleStop, handlePause,
    handleClear, handleDeleteStep, handleCopyScript, handleExportFile,
  } = useRecorderController();

  return (
    <div className="space-y-6 animate-fade-in">
      <RecorderHeader
        phase={phase}
        stepsCount={session.steps.length}
        savingElements={savingElements}
        onSaveElements={() => void handleSaveElements(session.steps, url)}
        onNavigateElements={() => navigate("/elements")}
      />

      {elementNotice && <div className="px-4 py-2.5 rounded-lg border border-success/30 bg-success/10 text-success text-sm">{elementNotice}</div>}

      <RecorderUrlBar
        url={url}
        onUrlChange={setUrl}
        phase={phase}
        sessionId={sessionId}
        cancellingVisit={cancellingVisit}
        onVisit={() => void handleVisit()}
        onStartRecording={() => void handleStartRecording()}
        onCancelVisit={() => void handleCancelVisit()}
        onPause={() => void handlePause()}
        onStop={() => void handleStop()}
        error={error}
        authNotice={authNotice}
        autoSavedInfo={autoSavedInfo}
      />

      {sessionId && ["browsing", "recording", "paused"].includes(phase) && (
        <EmbeddedViewport
          snapshot={snapshot}
          phase={phase}
          url={url}
          refreshingSnapshot={session.refreshingSnapshot}
          inspecting={inspecting}
          selectedElement={selectedElement}
          onRefreshSnapshot={() => void session.refreshSnapshot(true)}
          onViewportClick={(event) => void handleViewportClick(event)}
          onClearSelection={() => setSelectedElement(null)}
          selectedAction={selectedAction}
          selectedValue={selectedValue}
          performing={performing}
          onSelectAction={setSelectedAction}
          onSelectValue={setSelectedValue}
          onEmbeddedAction={() => void handleEmbeddedAction()}
        />
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <StepsList
          steps={session.steps}
          phase={phase}
          onClear={handleClear}
          onDeleteStep={handleDeleteStep}
        />
        <ScriptPreview
          generatedScript={generatedScript}
          copied={copied}
          stepsCount={session.steps.length}
          onCopy={() => void handleCopyScript()}
          onExportFile={handleExportFile}
          onOpenSaveDialog={saveCase.handleOpenSaveDialog}
        />
      </div>

      <PageUrlsList uniquePages={uniquePages} />

      {saveCase.showSaveDialog && (
        <SaveCaseDialog
          caseName={saveCase.caseName}
          caseDescription={saveCase.caseDescription}
          saving={saveCase.saving}
          savedCaseId={saveCase.savedCaseId}
          stepsCount={session.steps.length}
          onCaseNameChange={saveCase.setCaseName}
          onCaseDescriptionChange={saveCase.setCaseDescription}
          onClose={saveCase.closeSaveDialog}
          onSave={() => void saveCase.handleSaveCase()}
          onGoToAutomation={() => { saveCase.closeSaveDialog(); navigate("/ui-automation"); }}
        />
      )}
    </div>
  );
}
