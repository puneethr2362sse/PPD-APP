import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import {
  DetectedClaimVerification,
  VerificationResult,
  VerificationVerdict,
  VerifiedSource,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { historyService } from '../services/historyService';
import { cacheResultForRefresh, getCachedResultForRefresh } from '../services/verificationService';
import {
  ArrowLeft,
  History,
  RotateCcw,
  Share2,
  Check,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  HelpCircle,
  ImageIcon,
  FileText,
  Calendar,
  Eye,
  Cpu,
  Layers,
  Database,
  ListChecks,
  Scale,
  Info,
  Languages,
  Clock,
  RefreshCw,
} from 'lucide-react';

function getVerdictTheme(verdict?: VerificationVerdict | string) {
  const isTrue = verdict === 'TRUE' || verdict === 'REAL';
  const isFalse = verdict === 'FALSE' || verdict === 'FAKE';
  const isPartlyTrue = verdict === 'PARTLY_TRUE';
  const isMisleading = verdict === 'MISLEADING';

  if (isTrue) {
    return {
      border: 'border-emerald-500/40',
      bg: 'bg-emerald-950/20',
      badgeBg: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
      icon: <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />,
      shadow: 'shadow-[0_0_30px_rgba(16,185,129,0.12)]',
      label: 'TRUE / SUPPORTED',
    };
  }
  if (isFalse) {
    return {
      border: 'border-rose-500/40',
      bg: 'bg-rose-950/20',
      badgeBg: 'bg-rose-500/15 border-rose-500/30 text-rose-300',
      icon: <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />,
      shadow: 'shadow-[0_0_30px_rgba(244,63,94,0.12)]',
      label: 'FALSE / CONTRADICTED',
    };
  }
  if (isPartlyTrue) {
    return {
      border: 'border-amber-500/40',
      bg: 'bg-amber-950/20',
      badgeBg: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
      icon: <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />,
      shadow: 'shadow-[0_0_30px_rgba(245,158,11,0.12)]',
      label: 'PARTLY TRUE',
    };
  }
  if (isMisleading) {
    return {
      border: 'border-orange-500/40',
      bg: 'bg-orange-950/20',
      badgeBg: 'bg-orange-500/15 border-orange-500/30 text-orange-300',
      icon: <AlertTriangle className="w-5 h-5 text-orange-400 shrink-0" />,
      shadow: 'shadow-[0_0_30px_rgba(249,115,22,0.12)]',
      label: 'MISLEADING / OUT OF CONTEXT',
    };
  }
  return {
    border: 'border-slate-700',
    bg: 'bg-slate-900/60',
    badgeBg: 'bg-slate-800 border-slate-700 text-slate-300',
    icon: <HelpCircle className="w-5 h-5 text-slate-400 shrink-0" />,
    shadow: 'shadow-none',
    label: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
  };
}

function formatEnumLabel(value?: string): string {
  if (!value) return 'Unknown';
  return value.replace(/_/g, ' ');
}

function renderSourceList(sources: Array<Partial<VerifiedSource> & { name: string }>, emptyText: string) {
  if (!sources || sources.length === 0) {
    return <p className="text-xs text-slate-400 italic">{emptyText}</p>;
  }
  return (
    <ul className="space-y-2.5">
      {sources.map((source, idx) => (
        <li
          key={`${source.url || source.name}-${idx}`}
          className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs space-y-1"
        >
          <div className="flex items-start justify-between gap-2">
            {source.url ? (
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan-300 hover:text-cyan-200 hover:underline font-semibold inline-flex items-center gap-1.5 group"
              >
                <span>{source.name}</span>
                <ExternalLink className="w-3 h-3 opacity-70 group-hover:opacity-100 shrink-0" />
              </a>
            ) : (
              <span className="text-slate-200 font-semibold">{source.name}</span>
            )}
            {source.domain && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-400 shrink-0">
                {source.domain}
              </span>
            )}
          </div>
          {source.snippet && (
            <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">{source.snippet}</p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-400 pt-0.5">
            {source.pubDate && <span>Published: {source.pubDate}</span>}
            {source.contentInspected === true && (
              <span className="text-emerald-400">• Article content inspected</span>
            )}
            {source.contentInspected === false && (
              <span className="text-amber-400">• Headline/snippet only</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export const ResultPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const stateResult = (location.state as any)?.result as VerificationResult | undefined;
  const queryId = params.id || searchParams.get('id');

  const [result, setResult] = useState<VerificationResult | null>(() => {
    if (stateResult) {
      cacheResultForRefresh(stateResult);
      return stateResult;
    }
    return getCachedResultForRefresh(queryId);
  });
  const [isLoadingResult, setIsLoadingResult] = useState<boolean>(() => !stateResult && Boolean(queryId));

  useEffect(() => {
    if (stateResult) {
      cacheResultForRefresh(stateResult);
      setResult(stateResult);
      setIsLoadingResult(false);
      return;
    }
    if (queryId) {
      setIsLoadingResult(true);
      historyService
        .getScanById(queryId, currentUser?.email)
        .then((loaded) => {
          if (loaded) {
            cacheResultForRefresh(loaded);
            setResult(loaded);
          }
        })
        .finally(() => setIsLoadingResult(false));
    }
  }, [stateResult, queryId, currentUser?.email]);

  if (isLoadingResult) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin mx-auto" />
        <p className="text-xs font-mono text-slate-400">Loading verification record...</p>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-slate-900 border border-slate-800 text-slate-400 flex items-center justify-center mx-auto">
          <History className="w-7 h-7" />
        </div>
        <h2 className="font-display text-xl font-bold text-white">No Active Result Found</h2>
        <p className="text-xs text-slate-400">
          Please run a text or image scan to view verification results.
        </p>
        <Link
          to="/home"
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 text-white font-bold text-xs"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  const verdict = result.verdict;
  const theme = getVerdictTheme(verdict);
  const verdictLabel = result.verdictLabel || theme.label;

  const isTrue = verdict === 'TRUE' || verdict === 'REAL';
  const isFalse = verdict === 'FALSE' || verdict === 'FAKE';
  const neutralHeading =
    result.type === 'IMAGE'
      ? 'Image & Claim Analysis'
      : isTrue
        ? 'Claim Verification'
        : isFalse
          ? 'Claim Refutation'
          : 'Claim Analysis';

  const claimText = result.originalClaim || result.claim || result.fullContent || result.preview;
  const imageAuthenticityLabel =
    result.imageAuthenticityLabel ||
    (result.type === 'IMAGE' ? 'IMAGE AUTHENTICITY: NOT VERIFIED' : undefined);

  const evidenceSources = result.sources || [];
  const supportingEvidence =
    result.supportingEvidence ||
    result.imageModules?.claimVerification?.supportingEvidence ||
    evidenceSources.filter((s) => s.stance === 'SUPPORTING');
  const contradictingEvidence =
    result.contradictingEvidence ||
    result.imageModules?.claimVerification?.contradictingEvidence ||
    evidenceSources.filter((s) => s.stance === 'CONTRADICTING');
  const contextualEvidence =
    result.contextualEvidence ||
    result.imageModules?.claimVerification?.contextualEvidence ||
    evidenceSources.filter((s) => s.stance === 'CONTEXTUAL');

  const explain = result.explainThisImage || result.imageModules?.explainThisImage;
  const aiGen = result.imageModules?.aiGeneration;
  const manip = result.imageModules?.manipulation;
  const prov = result.imageModules?.provenance;
  const claimMod = result.imageModules?.claimVerification;
  const detectedClaims: DetectedClaimVerification[] =
    explain?.claimsDetected || claimMod?.claims || [];

  const allLimitations = Array.from(
    new Set([
      ...(result.evidenceLimitations || []),
      ...(result.aiNotice ? [result.aiNotice] : []),
      ...(prov?.limitations ? [prov.limitations] : []),
      ...(claimMod?.limitations ? [claimMod.limitations] : []),
    ])
  );

  const handleCopyReport = () => {
    const lines: string[] = [
      '[VerifyAI Verification Report]',
      `TYPE: ${result.type}`,
      `VERDICT: ${verdictLabel}`,
    ];
    if (imageAuthenticityLabel) lines.push(imageAuthenticityLabel);
    if (result.type === 'IMAGE') {
      lines.push(
        `Overview: ${explain?.overview?.visualSummary || result.imageDescription || 'Unavailable'}`
      );
      if (explain?.extractedText?.originalText || claimMod?.extractedText) {
        lines.push(
          `Extracted Text (${explain?.extractedText?.detectedLanguage || claimMod?.detectedLanguage || 'Unknown'}): ${explain?.extractedText?.originalText || claimMod?.extractedText}`
        );
      }
      if (detectedClaims.length > 0) {
        lines.push('Claims:');
        detectedClaims.forEach((c, idx) => {
          lines.push(
            `  ${idx + 1}. ${c.text} -> ${c.verdictLabel || c.verdict || (c.isVerifiable ? 'UNVERIFIED' : 'Non-factual')}`
          );
        });
      }
    } else {
      lines.push(`Claim: ${claimText}`);
    }
    lines.push(`Explanation: ${result.explanation}`);
    if (evidenceSources.length > 0) {
      lines.push('Sources:');
      evidenceSources.forEach((s) => lines.push(`- ${s.name}${s.url ? `: ${s.url}` : ''}`));
    }
    if (allLimitations.length > 0) {
      lines.push('Limitations:');
      allLimitations.forEach((l) => lines.push(`- ${l}`));
    }

    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    showToast('Verification report copied!', 'success');
    setTimeout(() => setCopied(false), 2500);
  };

  const hasAiFailureBanner =
    result.partialFailure ||
    (result.aiAnalysisStatus &&
      result.aiAnalysisStatus !== 'SUCCESS' &&
      result.aiAnalysisStatus !== 'SKIPPED');

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      {/* Top Navigation */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => navigate('/home')}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Dashboard</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4 text-cyan-400" />}
            <span>{copied ? 'Copied' : 'Copy Report'}</span>
          </button>

          <Link
            to="/history"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition-colors"
          >
            <History className="w-4 h-4 text-brand-400" />
            <span>History</span>
          </Link>
        </div>
      </div>

      {/* Service / Quota / Partial Failure Notice */}
      {hasAiFailureBanner && (
        <div className="p-4 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-mono font-bold uppercase text-amber-300">
              AI Analysis Status: {formatEnumLabel(result.aiAnalysisStatus)}
            </div>
            <p className="leading-relaxed">
              {result.aiNotice ||
                'AI analysis could not be fully completed. Available metadata and deterministic evidence checks are shown below.'}
            </p>
          </div>
        </div>
      )}

      {result.type === 'IMAGE' ? (
        <div className="space-y-5">
          {/* 1. Uploaded Image Preview */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
                <ImageIcon className="w-4 h-4" />
                <span>1. Uploaded Image Preview</span>
              </div>
              <span className="text-xs font-mono text-slate-400 truncate max-w-[240px]">
                {result.preview}
              </span>
            </div>

            {result.imageUrl ? (
              <div className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 max-h-80 flex items-center justify-center">
                <img
                  src={result.imageUrl}
                  alt="Uploaded inspection preview"
                  className="max-h-80 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-slate-950/70 border border-slate-800 text-center text-xs text-slate-400">
                Image preview is unavailable after session reload (raw Base64 image data is not stored in the cloud database for privacy and storage efficiency).
              </div>
            )}
          </section>

          {/* 2. Explain This Image */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
                <Eye className="w-4 h-4" />
                <span>2. Explain This Image</span>
              </div>
              {explain?.overview?.sceneType && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                  {formatEnumLabel(explain.overview.sceneType)}
                </span>
              )}
            </div>

            <div className="space-y-3 text-sm text-slate-200 leading-relaxed">
              <p>
                {explain?.overview?.visualSummary ||
                  result.imageDescription ||
                  'Visual overview is unavailable for this image.'}
              </p>

              {explain?.overview?.context && (
                <p className="text-xs text-slate-300 bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <strong className="text-white">Visual Context: </strong>
                  {explain.overview.context}
                </p>
              )}

              {explain?.overview?.objectsAndSubjects &&
                explain.overview.objectsAndSubjects.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {explain.overview.objectsAndSubjects.map((obj, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300"
                      >
                        {obj}
                      </span>
                    ))}
                  </div>
                )}

              {explain?.overview?.uncertaintyNote && (
                <p className="text-xs text-amber-300/90 italic">{explain.overview.uncertaintyNote}</p>
              )}
            </div>
          </section>

          {/* 3. Extracted Text (OCR) */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
                <Languages className="w-4 h-4" />
                <span>3. Extracted Text (OCR)</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-slate-900 border border-slate-700 text-slate-300">
                Language: {explain?.extractedText?.detectedLanguage || claimMod?.detectedLanguage || 'None'}
              </span>
            </div>

            {explain?.extractedText?.originalText || claimMod?.extractedText ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                  <div className="text-[11px] font-mono uppercase text-slate-400">
                    Original Extracted Text
                  </div>
                  <p className="text-sm text-white whitespace-pre-wrap font-sans">
                    {explain?.extractedText?.originalText || claimMod?.extractedText}
                  </p>
                </div>

                {(explain?.extractedText?.cleanedReadableText || claimMod?.cleanedReadableText) &&
                  (explain?.extractedText?.cleanedReadableText || claimMod?.cleanedReadableText) !==
                    (explain?.extractedText?.originalText || claimMod?.extractedText) && (
                    <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                      <div className="text-[11px] font-mono uppercase text-slate-400">
                        Cleaned Readable Version
                      </div>
                      <p className="text-sm text-slate-200 whitespace-pre-wrap">
                        {explain?.extractedText?.cleanedReadableText || claimMod?.cleanedReadableText}
                      </p>
                    </div>
                  )}

                {((explain?.extractedText?.importantHeadlines?.length || 0) > 0 ||
                  (explain?.extractedText?.captions?.length || 0) > 0 ||
                  (explain?.extractedText?.articleSummaries?.length || 0) > 0 ||
                  (explain?.extractedText?.decorativeText?.length || 0) > 0 ||
                  (explain?.extractedText?.detectedDates?.length || 0) > 0) && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {explain?.extractedText?.importantHeadlines?.map((h, i) => (
                      <span key={`hl-${i}`} className="px-2.5 py-1 rounded-lg bg-cyan-950/50 border border-cyan-500/30 text-cyan-200">
                        Headline: {h}
                      </span>
                    ))}
                    {explain?.extractedText?.captions?.map((cap, i) => (
                      <span key={`cap-${i}`} className="px-2.5 py-1 rounded-lg bg-teal-950/50 border border-teal-500/30 text-teal-200">
                        Caption: {cap}
                      </span>
                    ))}
                    {explain?.extractedText?.articleSummaries?.map((sum, i) => (
                      <span key={`sum-${i}`} className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200">
                        Summary: {sum}
                      </span>
                    ))}
                    {explain?.extractedText?.detectedDates?.map((d, i) => (
                      <span key={`dt-${i}`} className="px-2.5 py-1 rounded-lg bg-indigo-950/50 border border-indigo-500/30 text-indigo-200">
                        Date: {d}
                      </span>
                    ))}
                    {explain?.extractedText?.decorativeText?.map((dec, i) => (
                      <span key={`dec-${i}`} className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-400">
                        UI / Decorative: {dec}
                      </span>
                    ))}
                  </div>
                )}

                {explain?.extractedText?.isIncomplete && (
                  <p className="text-xs text-amber-300 italic">
                    Note: Text extraction may be incomplete ({explain.extractedText.extractionNote || 'cropped or blurry regions'}).
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic">
                {explain?.extractedText?.extractionNote ||
                  claimMod?.extractionNote ||
                  'No readable text detected in this image.'}
              </p>
            )}
          </section>

          {/* 4. Claims Detected */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
                <ListChecks className="w-4 h-4" />
                <span>4. Claims Detected</span>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {detectedClaims.length} item(s)
              </span>
            </div>

            {detectedClaims.length > 0 ? (
              <ul className="space-y-2.5">
                {detectedClaims.map((c, idx) => (
                  <li
                    key={c.id || idx}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="text-sm text-white font-medium">
                        {idx + 1}. {c.text}
                      </div>
                      <div className="flex flex-wrap gap-2 text-[10px] font-mono text-slate-400">
                        <span>Type: {formatEnumLabel(c.type)}</span>
                        <span>• {c.isVerifiable ? 'Verifiable Claim' : 'Non-verifiable / Context Only'}</span>
                        {c.detectedLanguage && <span>• {c.detectedLanguage}</span>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400 italic">
                {explain?.noClaimExplanation ||
                  'No verifiable factual claims were detected in this image.'}
              </p>
            )}
          </section>

          {/* 5. Image Authenticity Assessment (Decoupled from Claim Verification) */}
          <section className={`glass-card rounded-3xl p-5 sm:p-6 border ${theme.border} ${theme.bg} ${theme.shadow} space-y-4`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-300 font-bold">
                <ShieldCheck className="w-4 h-4 text-brand-400" />
                <span>5. Image Authenticity Assessment</span>
              </div>
              <span className="text-[11px] font-mono text-slate-400">{neutralHeading}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-slate-900/90 border border-slate-700 text-slate-200 font-mono font-bold text-xs sm:text-sm">
                <span>{imageAuthenticityLabel}</span>
              </div>

              <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl border font-mono font-bold text-xs sm:text-sm ${theme.badgeBg}`}>
                {theme.icon}
                <span>CLAIM VERDICT: {verdictLabel}</span>
              </div>

              {result.underlyingClaimVerdict &&
                result.imageContextStatus === 'MISLEADING_OUT_OF_CONTEXT' &&
                result.underlyingClaimVerdict !== verdict && (
                  <>
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl border font-mono font-bold text-xs sm:text-sm bg-emerald-500/15 border-emerald-500/30 text-emerald-300">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>UNDERLYING FACT: {result.underlyingClaimVerdictLabel || result.underlyingClaimVerdict}</span>
                    </div>
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl border font-mono font-bold text-xs sm:text-sm bg-orange-500/15 border-orange-500/30 text-orange-300">
                      <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0" />
                      <span>IMAGE CONTEXT: {result.imageContextLabel || 'MISLEADING / OUT OF CONTEXT'}</span>
                    </div>
                  </>
                )}
            </div>

            {result.imageContextExplanation && (
              <p className="text-xs sm:text-sm text-orange-200 bg-orange-950/30 border border-orange-500/30 rounded-xl p-3 leading-relaxed">
                <strong className="text-orange-300">Context &amp; Temporal Assessment: </strong>
                {result.imageContextExplanation}
              </p>
            )}

            <p className="text-xs text-slate-300 leading-relaxed">
              Image visual authenticity, underlying factual accuracy, and presentation context are evaluated independently. A genuine photograph can carry a false caption, and a true historical event can be presented in a misleading current-news context.
            </p>
          </section>

          {/* 6. AI-Generated Image Assessment */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-brand-300 font-bold">
                <Cpu className="w-4 h-4" />
                <span>6. AI-Generated Image Assessment</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-900 border border-slate-700 text-slate-200">
                {formatEnumLabel(aiGen?.assessment || aiGen?.status || 'INCONCLUSIVE')}
              </span>
            </div>

            <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <p>
                <strong className="text-white">Visual Observations: </strong>
                {aiGen?.observations || 'Unavailable.'}
              </p>
              {aiGen?.conclusion && (
                <p>
                  <strong className="text-white">Conclusion: </strong>
                  {aiGen.conclusion}
                </p>
              )}
              <p className="text-[11px] text-slate-400 italic">
                Limitation: {aiGen?.limitations || 'Gemini visual reasoning is not a validated forensic AI detector.'}
              </p>
            </div>
          </section>

          {/* 7. Manipulation Assessment */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-brand-300 font-bold">
                <Layers className="w-4 h-4" />
                <span>7. Manipulation Assessment</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-900 border border-slate-700 text-slate-200">
                {formatEnumLabel(manip?.assessment || manip?.status || 'INCONCLUSIVE')}
              </span>
            </div>

            <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <p>
                <strong className="text-white">Observations: </strong>
                {manip?.observations || 'Unavailable.'}
              </p>
              {manip?.conclusion && (
                <p>
                  <strong className="text-white">Conclusion: </strong>
                  {manip.conclusion}
                </p>
              )}
              <p className="text-[11px] text-slate-400 italic">
                Limitation: {manip?.limitations || 'Ordinary cropping, filters, and text overlays do not prove deceptive manipulation.'}
              </p>
            </div>
          </section>

          {/* 8. Source and Provenance */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
                <Database className="w-4 h-4" />
                <span>8. Source and Provenance</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-amber-950/60 border border-amber-500/30 text-amber-300">
                Reverse Image Search: {prov?.reverseSearchLabel || 'NOT CONFIGURED'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase">Format</div>
                <div className="font-mono font-bold text-white mt-0.5">{prov?.format || 'Unknown'}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase">Dimensions</div>
                <div className="font-mono font-bold text-white mt-0.5">
                  {prov?.dimensions ? `${prov.dimensions.width} × ${prov.dimensions.height}` : 'Unavailable'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase">File Size</div>
                <div className="font-mono font-bold text-white mt-0.5">
                  {typeof prov?.fileSizeKB === 'number' ? `${prov.fileSizeKB} KB` : 'Unavailable'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase">EXIF / C2PA</div>
                <div className="font-mono font-bold text-white mt-0.5">
                  {prov?.c2paFound ? 'C2PA Marker (Unvalidated)' : prov?.exifFound ? 'EXIF Present' : 'None Embedded'}
                </div>
              </div>
            </div>

            {prov?.softwareTags && prov.softwareTags.length > 0 && (
              <div className="text-xs text-slate-300">
                <strong className="text-white">Embedded Software Tags: </strong>
                {prov.softwareTags.join(', ')}
              </div>
            )}

            <p className="text-xs text-slate-300 leading-relaxed">{prov?.summary}</p>
          </section>

          {/* 9. Claim-by-Claim Verification */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
              <Scale className="w-4 h-4" />
              <span>9. Claim-by-Claim Verification</span>
            </div>

            {detectedClaims.filter((c) => c.isVerifiable).length > 0 ? (
              <div className="space-y-4">
                {detectedClaims
                  .filter((c) => c.isVerifiable)
                  .map((c, idx) => {
                    const cTheme = getVerdictTheme(c.verdict || 'UNVERIFIED');
                    return (
                      <div
                        key={c.id || idx}
                        className={`p-4 rounded-2xl border ${cTheme.border} ${cTheme.bg} space-y-2.5`}
                      >
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <div className="text-sm font-semibold text-white">
                            Claim {idx + 1}: "{c.originalClaim || c.text}"
                          </div>
                          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-mono font-bold ${cTheme.badgeBg}`}>
                            {cTheme.icon}
                            <span>{c.verdictLabel || cTheme.label}</span>
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-300">
                          {c.detectedLanguage && <span>Language: {c.detectedLanguage}</span>}
                          {c.underlyingClaimVerdict && c.underlyingClaimVerdict !== c.verdict && (
                            <span className="text-emerald-300">
                              • Underlying Fact: {c.underlyingClaimVerdictLabel || c.underlyingClaimVerdict}
                            </span>
                          )}
                          {c.imageContextLabel && (
                            <span className={c.imageContextStatus === 'MISLEADING_OUT_OF_CONTEXT' ? 'text-orange-300' : 'text-slate-300'}>
                              • Context: {c.imageContextLabel}
                            </span>
                          )}
                          {c.timeline?.eventDate && (
                            <span>• Event Date: {c.timeline.eventDate}</span>
                          )}
                          {c.timeline?.imageDisplayedDate && (
                            <span>• Image Date: {c.timeline.imageDisplayedDate}</span>
                          )}
                          {(c.temporalClassification || c.temporalContext) && (
                            <span>
                              • Temporal: {formatEnumLabel(c.temporalClassification || c.temporalContext)}
                            </span>
                          )}
                          {c.confirmationLevel && (
                            <span>• Status: {formatEnumLabel(c.confirmationLevel)}</span>
                          )}
                        </div>

                        {c.explanation && (
                          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                            {c.explanation}
                          </p>
                        )}

                        {c.limitations && (
                          <p className="text-[11px] text-amber-300/90 italic">
                            Note: {c.limitations}
                          </p>
                        )}

                        {c.sources && c.sources.length > 0 && (
                          <div className="pt-1">
                            {renderSourceList(c.sources, 'No sources retrieved for this claim.')}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic">
                {explain?.noClaimExplanation ||
                  result.explanation ||
                  'No verifiable factual claims were detected in this image.'}
              </p>
            )}
          </section>

          {/* 10. Supporting and Contradicting Evidence */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
              <FileText className="w-4 h-4" />
              <span>10. Supporting and Contradicting Evidence</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-xs font-mono font-bold text-emerald-400 uppercase">
                  Supporting Evidence ({supportingEvidence.length})
                </div>
                {renderSourceList(supportingEvidence, 'No supporting evidence retrieved.')}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-mono font-bold text-rose-400 uppercase">
                  Contradicting Evidence ({contradictingEvidence.length})
                </div>
                {renderSourceList(contradictingEvidence, 'No contradicting evidence retrieved.')}
              </div>
            </div>

            {contextualEvidence.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <div className="text-xs font-mono font-bold text-slate-300 uppercase">
                  Contextual Information ({contextualEvidence.length})
                </div>
                {renderSourceList(contextualEvidence, '')}
              </div>
            )}
          </section>

          {/* 11. Sources and Limitations */}
          <section className="glass-card rounded-3xl p-5 sm:p-6 border border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-cyan-300 font-bold">
              <Info className="w-4 h-4" />
              <span>11. Sources and Limitations</span>
            </div>

            {renderSourceList(evidenceSources, 'No external web sources were retrieved for this image.')}

            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
              <div className="text-[11px] font-mono font-bold uppercase text-slate-400">
                Verification Limitations & Disclaimers
              </div>
              <ul className="list-disc list-inside text-xs text-slate-300 space-y-1">
                {allLimitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
                {result.scoreUnavailableReason && <li>{result.scoreUnavailableReason}</li>}
              </ul>
            </div>
          </section>
        </div>
      ) : (
        /* TEXT VERIFICATION RESULT VIEW */
        <div className="space-y-6">
          <div className={`glass-card rounded-3xl p-6 sm:p-8 border ${theme.border} ${theme.bg} ${theme.shadow} space-y-6`}>
            {/* Header */}
            <div className="space-y-2 border-b border-slate-800/80 pb-5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-400">
                  <FileText className="w-4 h-4 text-cyan-400" />
                  <span>{neutralHeading}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {result.detectedLanguage && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-slate-900 border border-slate-700 text-slate-300">
                      Language: {result.detectedLanguage}
                    </span>
                  )}
                  {result.temporalClassification && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-indigo-950/60 border border-indigo-500/30 text-indigo-300 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{formatEnumLabel(result.temporalClassification)}</span>
                    </span>
                  )}
                </div>
              </div>

              <p className="text-base sm:text-lg font-semibold text-white leading-snug">
                "{claimText}"
              </p>
            </div>

            {/* Verdict Badge (No arbitrary score) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className={`inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border font-mono font-bold text-sm sm:text-base tracking-wide ${theme.badgeBg}`}>
                  {theme.icon}
                  <span>VERDICT: {verdictLabel}</span>
                </div>

                {result.confirmationLevel && (
                  <span className="px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700 text-slate-300 font-mono text-xs">
                    {formatEnumLabel(result.confirmationLevel)}
                  </span>
                )}
              </div>

              <div className="pt-2">
                <p className="text-sm sm:text-base text-slate-200 leading-relaxed font-sans">
                  <strong className="text-white font-semibold">Explanation: </strong>
                  {result.explanation}
                </p>
              </div>
            </div>

            {/* Timeline context */}
            {result.timeline && (result.timeline.eventDate || result.timeline.publicationDate) && (
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400 pt-1">
                <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                {result.timeline.eventDate && (
                  <span>
                    Event Date: <strong className="text-slate-200">{result.timeline.eventDate}</strong>
                  </span>
                )}
                {result.timeline.publicationDate && (
                  <span>
                    • Reported: <strong className="text-slate-200">{result.timeline.publicationDate}</strong>
                  </span>
                )}
              </div>
            )}

            {/* Supporting vs Contradicting vs Contextual Evidence */}
            <div className="pt-4 border-t border-slate-800/80 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                    Supporting Evidence ({supportingEvidence.length})
                  </div>
                  {renderSourceList(supportingEvidence, 'No supporting evidence retrieved.')}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-mono font-bold uppercase tracking-wider text-rose-400">
                    Contradicting Evidence ({contradictingEvidence.length})
                  </div>
                  {renderSourceList(contradictingEvidence, 'No contradicting evidence retrieved.')}
                </div>
              </div>

              {contextualEvidence.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
                    Contextual Sources ({contextualEvidence.length})
                  </div>
                  {renderSourceList(contextualEvidence, '')}
                </div>
              )}
            </div>

            {/* Sources & Limitations */}
            {(allLimitations.length > 0 || result.scoreUnavailableReason) && (
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="text-[11px] font-mono font-bold uppercase text-slate-400">
                  Evidence Limitations
                </div>
                <ul className="list-disc list-inside text-xs text-slate-300 space-y-1">
                  {allLimitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                  {result.scoreUnavailableReason && <li>{result.scoreUnavailableReason}</li>}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Action CTAs */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <Link
          to={result.type === 'IMAGE' ? '/scan/image' : '/scan/text'}
          className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Verify Another Claim</span>
        </Link>

        <Link
          to="/history"
          className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-glow-cyan transition-all cursor-pointer"
        >
          <History className="w-4 h-4" />
          <span>View Scan History</span>
        </Link>
      </div>
    </div>
  );
};
