/**
 * @file ChoristerHubPage.tsx
 * @description Moja karta: a member's record. Its head (`MemberHead`) over three
 * views: who I sing with in my concerts, the knowledge base (Niezbędnik) to
 * read, and my long-horizon journey. Phone first. The management keeps
 * Niezbędnik in Biuro (`KnowledgeBasePage`); a manager previewing a member
 * sees this card as the member does. Default export for React.lazy route
 * loading.
 * @module features/chorister-hub/ChoristerHubPage
 */
import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SheetTabs } from '@/shared/ui/composites/SheetTabs';
import { PageTransition } from '@/shared/ui/kinematics/PageTransition';
import { EtherealLoader } from '@/shared/ui/kinematics/EtherealLoader';

import { MemberHead } from './components/MemberHead';
import { MySectionModule } from './components/MySectionModule';
import { KnowledgeBaseModule } from './components/KnowledgeBaseModule';
import { ArtistIdentityModule } from './components/ArtistIdentityModule';
import { DocumentPreviewModal } from './components/modals/DocumentPreviewModal';
import type { DocumentFileDTO } from './types/chorister-hub.dto';

type Tab = 'team' | 'knowledge' | 'journey';

export default function ChoristerHubPage(): React.JSX.Element {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<Tab>('team');
  const [previewDocument, setPreviewDocument] = useState<DocumentFileDTO | null>(null);

  const tabs = useMemo(
    () => [
      { id: 'team' as const, label: t('chorister_hub.tabs.team', 'Z kim śpiewam') },
      { id: 'knowledge' as const, label: t('chorister_hub.tabs.knowledge', 'Niezbędnik') },
      { id: 'journey' as const, label: t('chorister_hub.tabs.journey', 'Moja droga') },
    ],
    [t],
  );

  return (
    <PageTransition>
      <div className="mx-auto max-w-3xl cursor-default space-y-6 px-1 pb-28 pt-6 sm:px-0">
        <Suspense fallback={<EtherealLoader />}>
          <MemberHead />
        </Suspense>

        <SheetTabs
          ariaLabel={t('chorister_hub.tabs.aria_label', 'Sekcje karty')}
          items={tabs}
          value={activeTab}
          onChange={setActiveTab}
        />

        <Suspense fallback={<EtherealLoader />}>
          {activeTab === 'team' && <MySectionModule />}
          {activeTab === 'knowledge' && <KnowledgeBaseModule onPreviewDocument={setPreviewDocument} />}
          {activeTab === 'journey' && <ArtistIdentityModule />}
        </Suspense>
      </div>

      <DocumentPreviewModal previewDocument={previewDocument} onClose={() => setPreviewDocument(null)} />
    </PageTransition>
  );
}
