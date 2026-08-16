import type { ObjectTypeUi } from './panelTypes';
import { useT } from '../hooks/useT';
import { ContentEditorButton } from '../components/Properties/ContentEditorButton';
import { UnitNumberInput } from '../components/Properties/UnitNumberInput';
import { RotationSelect } from '../components/Properties/RotationSelect';
import { SectionCard, StaticSectionCard } from '../components/Properties/SectionCard';
import { FieldLabel } from '../components/Properties/ZplCmd';
import type { ImageDbProps } from '@zplab/core/registry/imagedb';

/** «Imagen DB» properties panel: binds the object to a product/record binary
 *  field via the same {x} field-binding gesture as text/barcode fields
 *  (ContentEditorButton -> VariableBuilderModal), instead of a local file
 *  upload like the static `image` type. See docs/plan-imagen-db.md paso 6. */
export const imagedbPanel: ObjectTypeUi<ImageDbProps> = {
  PropertiesPanel: ({ obj, onChange }) => {
    const t = useT();
    const loc = t.registry.imagedb;
    const p = obj.props;
    return (
      <>
        <StaticSectionCard title={t.properties.contentSection} cmd="^GF">
          <div className="flex flex-col gap-1">
            <FieldLabel cmd="^FD">{loc.content}</FieldLabel>
            <ContentEditorButton obj={obj} />
          </div>
        </StaticSectionCard>

        <SectionCard id={`${obj.type}-settings`} title={t.properties.settingsSection}>
          <UnitNumberInput
            label={loc.widthDots}
            scope="page"
            valueDots={p.widthDots}
            minDots={8}
            onChangeDots={(widthDots) => widthDots !== undefined && onChange({ widthDots })}
            zplCmd="^GF"
          />
          <UnitNumberInput
            label={loc.heightDots}
            scope="page"
            valueDots={p.heightDots}
            minDots={8}
            onChangeDots={(heightDots) => heightDots !== undefined && onChange({ heightDots })}
            zplCmd="^GF"
          />

          <div className="flex flex-col gap-1">
            <FieldLabel cmd="^GF">{loc.threshold}</FieldLabel>
            <input
              type="range"
              min={1}
              max={255}
              value={p.threshold}
              onChange={(e) => onChange({ threshold: Number(e.target.value) })}
              className="accent-accent"
            />
            <span className="text-[10px] text-muted font-mono text-right">{p.threshold}</span>
          </div>

          <RotationSelect
            value={p.rotation ?? 'N'}
            onChange={(rotation) => onChange({ rotation })}
            zplCmd="^GF"
          />
        </SectionCard>
      </>
    );
  },
};
