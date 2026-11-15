import React, { useState } from 'react';
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";

export default function FeatureRequestForm() {

    // =================================================================
    //  ZONA DE VERIFICAÇÕES (VALIDAÇÃO NO FRONTEND)
    // =================================================================
  // 1. A NOSSA "CAIXA DE MEMÓRIA"
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    product: 'reports', 
    category: 'feature',
    tags: ''
  });

  // 2. FUNÇÃO QUE ATUALIZA A MEMÓRIA
  // Sempre que o utilizador escreve algo, esta função descobre qual foi o campo (id) e atualiza o valor
  const handleChange = (e) => {
    const { id, value } = e.target;
    setFormData((dadosAnteriores) => ({
      ...dadosAnteriores,
      [id]: value
    }));
  };

// 3. O NOSSO "CARTEIRO" (Ligação ao Django)
  const handleSubmit = async () => {
    // 3.1. Podemos adicionar um estado de "loading" aqui mais tarde
    console.log("A enviar a encomenda para o Django...");

    try {
      const response = await fetch('http://localhost:8000/api/requests/', {
        method: 'POST', 
        headers: {
          'Content-Type': 'application/json',
          // 'Authorization': `Bearer ${teuToken}` 
        },
        body: JSON.stringify(formData) 
      });

      if (response.ok) {
        const data = await response.json();
        console.log("Sucesso! O Django respondeu:", data);
        alert("Pedido criado com sucesso no Django!");
        
        // Limpar o formulário depois do sucesso
        setFormData({
          title: '',
          description: '',
          product: 'Reports',
          category: 'Reporting',
          tags: ''
        });
      } else {
        const errorData = await response.json();
        console.error("O Django rejeitou o pedido:", errorData);
        alert("Erro ao criar pedido. Verifica a consola.");
      }
    } catch (error) {
      console.error("O Carteiro tropeçou (Erro de rede):", error);
      alert("Erro de ligação. O servidor Django está ligado?");
    }
  };

  return (
    <div className="max-w-7xl mx-auto">
      
      {/* CABEÇALHO DA PÁGINA (Mantém-se igual) */}
      <div className="flex justify-between items-start mb-6">
        <div>
          <button className="text-sm text-slate-500 hover:text-slate-700 mb-2 flex items-center gap-1">
            ← Feature requests
          </button>
          <h1 className="text-2xl font-bold text-slate-900">New feature request</h1>
          <p className="text-sm text-slate-500 mt-1">Describe the problem first, the solution can follow.</p>
        </div>

        <div className="bg-slate-100 p-1 rounded-lg flex border border-slate-200">
          <button className="bg-blue-600 text-white text-sm font-medium px-4 py-2 rounded-md shadow-sm">
            New request
          </button>
          <button className="text-slate-600 hover:text-slate-900 text-sm font-medium px-4 py-2 rounded-md">
            Edit existing
          </button>
        </div>
      </div>

      {/* ÁREA PRINCIPAL */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* COLUNA ESQUERDA: Formulário */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="p-6 space-y-6 flex-1">
            
            {/* Título */}
            <div className="space-y-2">
              <div className="flex justify-between">
                <Label htmlFor="title" className="text-slate-600 font-normal text-sm">Title</Label>
                <span className="text-xs text-slate-400">{formData.title.length} / 80</span>
              </div>
              <Input 
                id="title" 
                placeholder="Short, descriptive title" 
                className="border-slate-200"
                value={formData.title} 
                onChange={handleChange}
                maxLength={80}
              />
            </div>

            {/* Descrição */}
            <div className="space-y-2">
              <Label htmlFor="description" className="text-slate-600 font-normal text-sm">Description</Label>
              <Textarea 
                id="description" 
                placeholder="Describe your feature here..." 
                className="min-h-[120px] border-slate-200 resize-y"
                value={formData.description}
                onChange={handleChange}
              />
            </div>

            {/* Produto e Categoria */}
           {/* Produto */}
            <div className="space-y-2">
              <Label htmlFor="product_module" className="text-slate-600 font-normal text-sm">Product / module</Label>
              <select 
                id="product_module" // <--- Mudou de "product" para "product_module"
                value={formData.product_module}
                onChange={handleChange}
                className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              >
                {/* Os "values" agora são os códigos em minúsculas que o Django espera */}
                <option value="reports">Reports & Analytics</option>
                <option value="dashboard">Dashboard & Core</option>
                <option value="settings">System Settings</option>
              </select>
            </div>

            {/* Categoria */}
            <div className="space-y-2">
              <Label htmlFor="category" className="text-slate-600 font-normal text-sm">Category</Label>
              <select 
                id="category" 
                value={formData.category}
                onChange={handleChange}
                className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              >
                <option value="feature">New Feature</option>
                <option value="bug">Bug / Error</option>
                <option value="enhancement">Enhancement</option>
              </select>
            </div>

            {/* Tags */}
            <div className="space-y-2">
              <Label htmlFor="tags" className="text-slate-600 font-normal text-sm">Tags</Label>
              <Input 
                id="tags" 
                placeholder="Add a tag and press Enter" 
                className="border-slate-200"
                value={formData.tags}
                onChange={handleChange}
              />
            </div>

            {/* Anexos (Deixamos visual por agora) */}
            <div className="space-y-2 mt-4">
              <Label className="text-slate-600 font-normal text-sm">Attachments (optional)</Label>
              <div className="border-2 border-dashed border-slate-200 rounded-lg p-10 flex items-center justify-center bg-slate-50/50 hover:bg-slate-50 transition-colors cursor-pointer">
                <span className="text-sm text-slate-500">Drop files or screenshots here</span>
              </div>
            </div>

          </div>

          {/* Rodapé do Formulário */}
          <div className="border-t border-slate-100 p-6 bg-slate-50/50 flex justify-end gap-3">
            <Button variant="outline" className="border-slate-200 text-slate-700 bg-white">Cancel</Button>
            <Button variant="outline" className="border-slate-200 text-slate-700 bg-white">Save draft</Button>
            {/* LIGÁMOS O BOTÃO À NOSSA FUNÇÃO DE TESTE */}
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSubmit}>
              Submit request
            </Button>
          </div>
        </div>

        {/* COLUNA DIREITA: Similar Requests (Mantém-se igual) */}
        <div className="lg:col-span-1">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Similar requests</h3>
            <p className="text-sm text-slate-500 mb-4">Check before you submit, a vote may be enough.</p>
            <p className="text-sm text-slate-500">Start typing a title to see related requests.</p>
          </div>
        </div>

      </div>
    </div>
  );
}