"""Sugestão automática de user stories a partir de um pedido (P11).

Não usa IA: aplica regras simples ao título, à descrição e à categoria do pedido.
O resultado são rascunhos, que a equipa revê e edita antes de os usar.
"""
import re

ROLE_LABELS = {
    'customer': 'customer',
    'developer': 'developer',
    'product_owner': 'product owner',
    'scrum_master': 'scrum master',
}

# Uma segunda story conforme a categoria do pedido
CATEGORY_EXTRAS = {
    'bug': {
        'role': 'user',
        'goal': 'the problem {title} to be fixed',
        'benefit': 'I can work without errors',
        'criteria': [
            'Given the steps that caused the problem, when I repeat them, then the error no longer happens.',
            'Given the fix is released, when I use related features, then they still work as before.',
        ],
    },
    'ui_ux': {
        'role': 'user who navigates with the keyboard or a screen reader',
        'goal': '{title} to be accessible',
        'benefit': 'everyone can use it',
        'criteria': [
            'Given I only use the keyboard, when I use {title}, then I can reach and activate every control.',
            'Given a screen reader, when I open it, then every field and button has a clear label.',
        ],
    },
    'performance': {
        'role': 'user',
        'goal': '{title} to respond quickly',
        'benefit': "I don't have to wait",
        'criteria': [
            'Given normal load, when I use {title}, then it responds in under 2 seconds.',
        ],
    },
    'reporting': {
        'role': 'manager',
        'goal': 'to filter the data in {title}',
        'benefit': 'I see only what matters to me',
        'criteria': [
            'Given filters are applied, when I view or export the data, then only matching data is included.',
        ],
    },
    'integration': {
        'role': 'administrator',
        'goal': 'to configure {title}',
        'benefit': 'it connects to the tools we already use',
        'criteria': [
            'Given valid settings, when I save them, then the connection is tested and confirmed.',
            'Given the external service is down, when the integration runs, then a clear error is shown and nothing is lost.',
        ],
    },
}

# Para novas funcionalidades, melhorias e outros: uma story sobre erros
DEFAULT_EXTRA = {
    'role': 'user',
    'goal': 'clear feedback when {title} fails',
    'benefit': 'I know what went wrong and what to do next',
    'criteria': [
        'Given invalid data, when I use {title}, then I see a message explaining how to fix it.',
    ],
}


def _lower_first(text):
    """'Export reports to PDF' -> 'export reports to PDF' (mantém siglas como 'PDF export')."""
    text = text.strip().rstrip('.')
    if len(text) > 1 and text[0].isupper() and not text[1].isupper():
        return text[0].lower() + text[1:]
    return text


def _first_sentence(text, limit=200):
    text = ' '.join((text or '').split())
    if not text:
        return ''
    sentence = re.split(r'(?<=[.!?])\s', text, maxsplit=1)[0].rstrip('.!?')
    return sentence[:limit]


def suggest_stories(feature_request):
    """Devolve uma lista de rascunhos: {'role', 'goal', 'benefit', 'criteria': [texto, ...]}."""
    quoted_title = f'"{feature_request.title.strip()}"'
    goal = _lower_first(feature_request.title)
    if not goal.lower().startswith('to '):
        goal = f'to {goal}'  # "As a …, I want to export reports to PDF"
    author_role = getattr(feature_request.author, 'role', None)
    reason = _first_sentence(feature_request.description)

    main_criteria = [
        f'Given I am signed in, when I use {quoted_title}, then it works as described in the request.',
    ]
    if reason:
        main_criteria.append(f'It meets the original request: "{reason}".')

    stories = [{
        'role': ROLE_LABELS.get(author_role, 'user'),
        'goal': goal,
        'benefit': 'I get the value described in the request',
        'criteria': main_criteria,
    }]

    extra = CATEGORY_EXTRAS.get(feature_request.category, DEFAULT_EXTRA)
    stories.append({
        'role': extra['role'],
        'goal': extra['goal'].format(title=quoted_title),
        'benefit': extra['benefit'],
        'criteria': [criterion.format(title=quoted_title) for criterion in extra['criteria']],
    })
    return stories
