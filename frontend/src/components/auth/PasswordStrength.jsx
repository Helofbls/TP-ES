import React from 'react';

// Mesma regra usada no ecrã de Registo: 1 ponto por cada critério cumprido
export const getPasswordStrength = (pwd) => {
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  return score;
};

const PasswordStrength = ({ password }) => {
  const strength = getPasswordStrength(password);

  return (
    <>
      <div className="grid grid-cols-4 gap-1.5 pt-1">
        {[1, 2, 3, 4].map((level) => (
          <div
            key={level}
            className={`h-1 rounded-full transition-colors ${
              strength >= level
                ? strength <= 1
                  ? 'bg-red-500'
                  : strength <= 2
                  ? 'bg-amber-400'
                  : 'bg-emerald-500'
                : 'bg-slate-200'
            }`}
          />
        ))}
      </div>
      <p className="text-xs text-slate-500">
        Use at least 8 characters, mixing uppercase letters, numbers and symbols.
      </p>
    </>
  );
};

export default PasswordStrength;