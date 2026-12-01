import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { PRESET_OPTIONS } from '../../constants';
import type { FieldOverrides, SchemaField } from '../../types';

interface Props {
  fields: SchemaField[];
  overrides: FieldOverrides;
  onOverrideChange: (fieldPath: string, preset: string) => void;
  onReextract: () => void;
}

export function OverridesTab({ fields, overrides, onOverrideChange, onReextract }: Props) {
  return (
    <div className="card-panel">
      <div className="section-row">
        <div>
          <h3 className="card-title">
            <SlidersHorizontal size={17} /> Mapeador & Ajuste Fino de Tipagem de Campos
          </h3>
          <p className="field-hint">
            Defina exatamente o formato e gerador de cada campo extraído do seu modelo. (Ex: Altere "cnpjEmpresa" para CNPJ Formatado ou
            "numeroGtv" para Apenas Números em String).
          </p>
        </div>
        <button className="btn-secondary btn-sm" onClick={onReextract}>
          <RotateCcw size={13} /> Re-extrair Campos
        </button>
      </div>

      <div className="table-scroll">
        <table className="logs-table">
          <thead>
            <tr>
              <th>Caminho do Campo (Field Path)</th>
              <th>Tipo no Exemplo</th>
              <th>Gerador / Preset Selecionado</th>
            </tr>
          </thead>
          <tbody>
            {fields.length === 0 ? (
              <tr>
                <td colSpan={3} className="table-empty">
                  Nenhum campo estruturado detectado no modelo JSON. Cole uma estrutura válida na aba "Modelo JSON & Schema".
                </td>
              </tr>
            ) : (
              fields.map((field) => (
                <tr key={field.path}>
                  <td className="font-mono cell-strong">{field.path}</td>
                  <td>
                    <span className="type-badge">{field.detectedType}</span>
                  </td>
                  <td>
                    <select
                      className="form-control form-control-sm"
                      aria-label={`Gerador do campo ${field.path}`}
                      value={overrides[field.path] || 'auto'}
                      onChange={(e) => onOverrideChange(field.path, e.target.value)}
                    >
                      {PRESET_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
